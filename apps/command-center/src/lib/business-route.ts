import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import { operationIdSchema, PROJECT_MESSAGES, z } from '@colonyhub/content/business';
import {
  BusinessStoreUnavailableError,
  consumeRateLimit,
  getBusinessDb,
  hasDatabaseUrl,
  hasMenuPermission,
  isBusinessSuiteEnabled,
  isUuid,
  moneyFieldsIn,
  moneyView,
  writeAudit,
  type Actor,
  type MenuAction,
  type MenuKey,
  type MutationFailure,
  type MutationResult,
  type UserRecord,
} from '@colonyhub/db';
import { FileStoreUnavailableError } from '@/lib/file-store';
import { isSameOriginMutation, readBodyBytes, readJsonBody } from '@/lib/request-guard';
import { SEARCH_HEADER } from '@/lib/search-header';
import { requireApiUser } from '@/lib/session';

const DEFAULT_MAX_BYTES = 64 * 1024;
const MUTATIONS_PER_MINUTE = 60;
const AUDITED_DENIALS_PER_MINUTE = 5;
const FINANCE_REQUIRED = 'finance_required';

export type Access = { menu: MenuKey; action: MenuAction };

type RouteParams = Record<string, string>;

export type BusinessContext<S extends z.ZodTypeAny> = {
  request: Request;
  params: RouteParams;
  /** The parsed body, or the parsed query and search text for GET. Undefined without a schema. */
  input: z.output<S>;
  user: UserRecord;
  /** Pass this to the write functions of packages/db. */
  actor: Actor;
  can: (menu: MenuKey, action: MenuAction) => boolean;
};

/**
 * What a handler returns: a mutation result as it is, `{ ok: true, value }` for a read, or a Response
 * for anything that is not JSON.
 */
export type BusinessResult =
  | { ok: true; value: unknown; replayed?: boolean; status?: 200 | 201 }
  | MutationFailure
  | Response;

export type BusinessHandler<S extends z.ZodTypeAny> = (context: BusinessContext<S>) => Promise<BusinessResult>;

export type RouteHandler = (request: Request, context: { params: Promise<RouteParams> }) => Promise<Response>;

type BusinessRouteOptions<S extends z.ZodTypeAny> = (
  | Access
  | { authorize: (input: { params: RouteParams }) => Promise<Access | null> }
  | {
      /** What the audit calls the record when someone is refused. */
      recordType: string;
      /**
       * For reading a record that says itself who may see it, instead of one permission for the route.
       * Null means it does not exist. route-coverage.test.ts lists the routes that may use this.
       */
      allow: (input: { params: RouteParams; user: UserRecord }) => Promise<boolean | null>;
    }
) & {
  also?: Access[];
  /**
   * For what no custom role may see or change, whatever its permissions say. It comes on top of the
   * menu and action.
   */
  superadminOnly?: true;
  /** Without a schema the handler gets the raw body in `request`, for example an uploaded file. */
  schema?: S;
  /**
   * Without this, someone who lacks `finance:view` gets no field with money in any answer and cannot
   * send one either: see money-access.ts. Only for amounts that everyone who may use the route needs.
   * route-coverage.test.ts lists the routes that may say so.
   */
  openAmounts?: true;
  /** For a POST that only looks something up. It does not count as one of the changes per minute. */
  readOnly?: boolean;
  /** The body is never read any further than this, whatever its Content-Length says. */
  maxBytes?: number;
  /** Params called `id` or ending in `Id` that are not uuids. All others get a 404 unless they are one. */
  textParams?: readonly string[];
  handler: BusinessHandler<S>;
};

/** Business answers may hold client data, so no cache may keep one. */
function answer(status: number, body: Record<string, unknown>): NextResponse {
  return NextResponse.json(body, { status, headers: { 'Cache-Control': 'private, no-store' } });
}

export function refuse(
  status: number,
  code: string,
  error: string,
  extra: Record<string, unknown> = {},
): NextResponse {
  return answer(status, { ok: false, code, error, ...extra });
}

/** 201 for a mutation that made a new record. A refusal stays as it is. */
export function created<T>(result: MutationResult<T>): BusinessResult {
  return result.ok ? { ...result, status: 201 } : result;
}

/** The body of a request that makes something: `{ operationId, input }`. */
export function createBody<S extends z.ZodTypeAny>(input: S) {
  return z.object({ operationId: operationIdSchema, input }).strict();
}

/**
 * The body of a request that changes a record: `{ operationId, expectedRevision, patch }`. Only a record
 * that its first change makes, such as the business profile, has revisions from 0.
 */
export function changeBody<S extends z.ZodTypeAny>(patch: S, { from = 1 }: { from?: 0 | 1 } = {}) {
  return z.object({ operationId: operationIdSchema, expectedRevision: z.number().int().min(from), patch }).strict();
}

/** The body of a request that does something with a record as it is: `{ operationId, expectedRevision }`. */
export const revisionBody = z
  .object({ operationId: operationIdSchema, expectedRevision: z.number().int().min(1) })
  .strict();

/**
 * The only way to build a business API route; route-coverage.test.ts fails on any other export. It
 * refuses in a fixed order, and the handler only runs when every check passed. Amounts are taken out of
 * the answer for whoever may not see them, so a handler returns what is stored.
 */
export function businessRoute<S extends z.ZodTypeAny = z.ZodUndefined>(
  options: BusinessRouteOptions<S>,
): RouteHandler {
  return async (request, context) => {
    if (!isBusinessSuiteEnabled()) return refuse(404, 'not_found', 'Not found.');
    const correlationId = crypto.randomUUID();
    try {
      return await guardAndHandle(options, request, (await context.params) ?? {}, correlationId);
    } catch (error) {
      if (error instanceof BusinessStoreUnavailableError) {
        return refuse(503, 'database_required', 'A database is needed. This section is not connected to PostgreSQL yet.');
      }
      if (error instanceof FileStoreUnavailableError) {
        return refuse(503, 'file_store_required', 'File storage is not set up yet. Contact a superadmin.');
      }
      logFailure(request, correlationId, error);
      return refuse(500, 'unexpected', 'Something went wrong on the server. Try again, or give this code when you report it.', {
        correlationId,
      });
    }
  };
}

async function guardAndHandle<S extends z.ZodTypeAny>(
  options: BusinessRouteOptions<S>,
  request: Request,
  params: RouteParams,
  correlationId: string,
): Promise<Response> {
  const isMutation = request.method !== 'GET' && request.method !== 'HEAD';

  // The temporary password is checked further down, so a missing permission is always audited.
  const session = await requireApiUser({ allowPasswordChange: true });
  if (!session.ok) return refuse(401, 'session_required', 'Your session has ended. Sign in again.');
  const { user } = session;
  const actor: Actor = { userId: user.id, label: user.email, correlationId };

  if (isMutation && !isSameOriginMutation(request)) {
    return refuse(403, 'foreign_origin', 'Requests from other sites are refused.');
  }

  // Postgres fails on a malformed uuid, and authorize would be the first to ask it.
  const malformed = Object.entries(params).some(
    ([name, value]) => /^id$|Id$/.test(name) && !options.textParams?.includes(name) && !isUuid(value),
  );
  if (malformed) return refuse(404, 'not_found', 'Record not found.');

  const required = [...(options.also ?? [])];
  let isAllowed: boolean | null = true;
  if ('allow' in options) {
    isAllowed = await options.allow({ params, user });
  } else {
    const access = 'authorize' in options ? await options.authorize({ params }) : options;
    if (access) required.unshift(access);
    else isAllowed = null;
  }
  if (isAllowed === null) return refuse(404, 'not_found', 'Record not found.');
  const missing = required.filter(({ menu, action }) => !hasMenuPermission(user, menu, action));
  const needsSuperadmin = Boolean(options.superadminOnly) && !user.isSuperAdmin;
  if (!isAllowed || needsSuperadmin || missing.length > 0) {
    const refusedFor = missing.map(({ menu, action }) => `${menu}:${action}`);
    if (needsSuperadmin) refusedFor.push('superadmin');
    await recordDenied(actor, 'allow' in options ? options.recordType : (missing[0] ?? required[0]!).menu, refusedFor, params);
    return refuse(403, 'forbidden', 'Your role does not have permission for this.');
  }

  if (user.mustChangePassword) {
    return refuse(403, 'password_change_required', 'Replace your temporary password on the Account page first.');
  }

  if (isMutation && !options.readOnly) {
    const rate = await consumeRateLimit(`business:${user.id}`, MUTATIONS_PER_MINUTE, 60);
    if (!rate.allowed) {
      const response = refuse(429, 'too_many_requests', 'Too many changes. Wait a moment, then try again.');
      response.headers.set('Retry-After', String(rate.retryAfterSeconds));
      return response;
    }
  }

  const received = await readInput(options, request, isMutation);
  if (received instanceof Response) return received;

  if (!hasDatabaseUrl()) throw new BusinessStoreUnavailableError();
  const canSeeMoney = Boolean(options.openAmounts) || hasMenuPermission(user, 'finance', 'view');
  // Whatever is stored, so a refusal does not tell whether there is an amount.
  if (isMutation && !canSeeMoney && moneyFieldsIn(received.input).length > 0) {
    return refuse(403, FINANCE_REQUIRED, PROJECT_MESSAGES.finance_required);
  }

  const result = await options.handler({
    ...received,
    params,
    user,
    actor,
    can: (menu, action) => hasMenuPermission(user, menu, action),
  });
  return toResponse(result, canSeeMoney);
}

async function readInput<S extends z.ZodTypeAny>(
  { schema, maxBytes = DEFAULT_MAX_BYTES }: { schema?: S; maxBytes?: number },
  request: Request,
  isMutation: boolean,
): Promise<Response | { request: Request; input: z.output<S> }> {
  const tooLarge = () => refuse(413, 'body_too_large', 'The data you sent is too large.');

  if (!schema) {
    if (!isMutation || !request.body) return { request, input: undefined };
    const body = await readBodyBytes(request, maxBytes);
    if (!body) return tooLarge();
    const { url, method, headers, signal } = request;
    return { request: new Request(url, { method, headers, signal, body }), input: undefined };
  }

  let value: unknown;
  if (isMutation) {
    const body = await readJsonBody(request, maxBytes);
    if (!body.ok) {
      return body.status === 413 ? tooLarge() : refuse(400, 'invalid_json', 'The data you sent could not be read.');
    }
    value = body.value;
  } else {
    const query = readQuery(request);
    if (!query) {
      const issues = { q: `Send the search text in the ${SEARCH_HEADER} header.` };
      return refuse(400, 'invalid_input', 'This search could not be read.', { issues });
    }
    value = query;
  }
  const parsed = await schema.safeParseAsync(value, { errorMap: defaultMessage });
  if (!parsed.success) {
    return refuse(400, 'invalid_input', 'Check the marked fields again.', { issues: issuesByField(parsed.error) });
  }
  return { request, input: parsed.data };
}

/**
 * What people search for is often a name or a number, and addresses end up in access logs. So `q`
 * travels in a header, percent-encoded, and is refused in the address. Null when it is not usable.
 */
function readQuery(request: Request): Record<string, string> | null {
  const query = Object.fromEntries(new URL(request.url).searchParams);
  if ('q' in query) return null;
  const search = request.headers.get(SEARCH_HEADER);
  if (search === null) return query;
  try {
    return { ...query, q: decodeURIComponent(search) };
  } catch {
    return null;
  }
}

/** For checks whose schema has no message of its own: Zod's are in English, these screens are not. */
const defaultMessage: z.ZodErrorMap = (issue, context) => {
  // This map runs last, so a schema's own message arrives here as the default.
  if (context.defaultError !== z.defaultErrorMap(issue, context).message) return { message: context.defaultError };
  const isEmpty =
    (issue.code === 'invalid_type' && (issue.received === 'undefined' || issue.received === 'null')) ||
    (issue.code === 'too_small' && issue.type !== 'number' && issue.minimum === 1);
  return { message: isEmpty ? 'Required.' : 'This field is not valid.' };
};

/** `{ 'lines.0.amount': message }`, with the first message of each field. `_` is the whole form. */
function issuesByField(error: z.ZodError): Record<string, string> {
  const issues = new Map<string, string>();
  const add = (path: (string | number)[], message: string) => {
    const field = path.join('.') || '_';
    if (!issues.has(field)) issues.set(field, message);
  };
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) add([...issue.path, key], 'This field is not known.');
    } else {
      add(issue.path, issue.message);
    }
  }
  return Object.fromEntries(issues);
}

/** The one place where an answer leaves, so the one that takes the money out. */
function toResponse(result: BusinessResult, canSeeMoney: boolean): Response {
  if (result instanceof Response) return result;
  if (result.ok) {
    const { value, replayed, status = 200 } = result;
    return answer(status, { ok: true, value: moneyView(value, canSeeMoney), ...(replayed === undefined ? {} : { replayed }) });
  }
  switch (result.reason) {
    case 'conflict':
      return refuse(409, 'conflict', 'Someone else has just changed this record.', {
        currentRevision: result.currentRevision,
      });
    case 'not_found':
      return refuse(404, 'not_found', 'Record not found.');
    case 'invalid':
      return refuse(result.code === FINANCE_REQUIRED ? 403 : 422, result.code, result.message, {
        ...(result.issues && { issues: result.issues }),
        ...(result.openItems && { openItems: result.openItems }),
      });
  }
}

async function recordDenied(
  actor: Actor,
  entityType: string,
  refusedFor: string[],
  params: RouteParams,
): Promise<void> {
  if (!hasDatabaseUrl()) return;
  // Enough to see that someone keeps trying, without letting them fill the table.
  const budget = await consumeRateLimit(`business-denied:${actor.userId}`, AUDITED_DENIALS_PER_MINUTE, 60);
  if (!budget.allowed) return;
  await getBusinessDb().transaction((tx) =>
    writeAudit(tx, {
      actor,
      action: 'access.denied',
      entityType,
      // A text param can hold anything, so only a real id is kept.
      entityId: params.id && isUuid(params.id) ? params.id : null,
      fields: refusedFor,
      result: 'denied',
    }),
  );
}

/** Error messages can repeat what someone typed, so the log only gets codes, names and positions. */
function logFailure(request: Request, correlationId: string, error: unknown): void {
  const details: Record<string, unknown> = {
    correlationId,
    method: request.method,
    path: new URL(request.url).pathname,
  };
  if (error instanceof Error) {
    const { code, table_name: table, constraint_name: constraint } = error as unknown as Record<string, unknown>;
    const frames = (error.stack ?? '').split('\n').filter((line) => /^\s+at /.test(line));
    Object.assign(details, { name: error.name, code, table, constraint, at: frames.slice(0, 8).map((f) => f.trim()) });
  }
  console.error(`[business] ${JSON.stringify(details)}`);
}
