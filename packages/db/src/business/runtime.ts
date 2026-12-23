import { eq } from 'drizzle-orm';
import { operationIdSchema, type OpenItems } from '@colonyhub/content/business';
import { getPostgresDb, hasDatabaseUrl } from '../client';
import { contentHash } from './canonical-json';
import { businessAudit, businessOperations } from './schema';

type BusinessDb = ReturnType<typeof getPostgresDb>;
export type BusinessTx = Parameters<Parameters<BusinessDb['transaction']>[0]>[0];

/** `userId` is null for clients and workers. The label is stored in the audit, so never a client's name. */
export type Actor = { userId: string | null; label: string; correlationId: string };

export type MutationFailure =
  | { ok: false; reason: 'conflict'; currentRevision: number }
  | { ok: false; reason: 'not_found' }
  /**
   * `issues` has a message for every field that has to change first, by its path: `lines.0.unit`.
   * `openItems` comes with `open_items`, to be sent back as the confirmation.
   */
  | {
      ok: false;
      reason: 'invalid';
      code: string;
      message: string;
      issues?: Record<string, string>;
      openItems?: OpenItems;
    };

export type MutationResult<T> = { ok: true; value: T; replayed: boolean } | MutationFailure;

export type AuditEntry = {
  actor: Actor;
  /** `<entity>.<verb>`, for example `lead.update`. */
  action: string;
  entityType: string;
  entityId: string | null;
  /** Names of the changed fields, never what someone typed. Only reopening a project adds a date to one. */
  fields?: string[];
  result?: 'ok' | 'denied' | 'conflict' | 'error';
};

/** The business modules live in Postgres only; there is no local JSON store for them. */
export class BusinessStoreUnavailableError extends Error {
  constructor() {
    super('The business modules need DATABASE_URL.');
    this.name = 'BusinessStoreUnavailableError';
  }
}

export function getBusinessDb(): BusinessDb {
  if (!hasDatabaseUrl()) throw new BusinessStoreUnavailableError();
  return getPostgresDb();
}

export async function writeAudit(tx: BusinessTx, entry: AuditEntry): Promise<void> {
  await tx.insert(businessAudit).values({
    actorId: entry.actor.userId,
    actorLabel: entry.actor.label,
    action: entry.action,
    entityType: entry.entityType,
    entityId: entry.entityId,
    fields: entry.fields ?? [],
    result: entry.result ?? 'ok',
    correlationId: entry.actor.correlationId,
  });
}

/** Carries a refusal out of the transaction, so everything `run` wrote is rolled back. */
class MutationRefused extends Error {
  constructor(readonly failure: MutationFailure) {
    super('Mutation refused');
  }
}

/**
 * Every business write goes through here. `run` and the operation row commit together, so an
 * operation id that arrives again, even at the same moment, only reads the first result.
 *
 * - `input` is everything that decides what happens: the id of the target and the parsed body. The
 *   same operation id with another input, kind or actor is refused, never answered as a replay. Leave
 *   out what the server adds, such as today's date, or a retry would look like another change.
 * - `run` and `load` may only use `tx`: a second connection could wait for this one forever.
 * - `entityId` must be a uuid, because `business_operations.entity_id` is one.
 * - `load` returns null when the record no longer exists, which answers a replay with `not_found`.
 * - Clients all share the actor `userId: null`. Put the link id in `kind` for them, so an id made up
 *   by one client can never read what another client sent.
 */
export async function runMutation<T>(input: {
  actor: Actor;
  operationId: string;
  kind: string;
  input: unknown;
  run: (tx: BusinessTx) => Promise<{ entityId: string } | MutationFailure>;
  load: (tx: BusinessTx, entityId: string) => Promise<T | null>;
}): Promise<MutationResult<T>> {
  const { actor, operationId, kind, run, load } = input;
  const db = getBusinessDb();
  if (!operationIdSchema.safeParse(operationId).success) {
    return { ok: false, reason: 'invalid', code: 'invalid_operation_id', message: 'The operation code is not valid.' };
  }

  const inputHash = contentHash(input.input);

  try {
    return await db.transaction(async (tx): Promise<MutationResult<T>> => {
      const thisOperation = eq(businessOperations.operationId, operationId);
      // Waits while another transaction holds the same id: no row means that one has committed.
      const [claimed] = await tx
        .insert(businessOperations)
        .values({ operationId, actorId: actor.userId, kind, inputHash })
        .onConflictDoNothing({ target: businessOperations.operationId })
        .returning({ operationId: businessOperations.operationId });

      if (!claimed) {
        const [earlier] = await tx.select().from(businessOperations).where(thisOperation);
        if (
          !earlier?.entityId ||
          earlier.kind !== kind ||
          earlier.actorId !== actor.userId ||
          earlier.inputHash !== inputHash
        ) {
          throw new MutationRefused({
            ok: false,
            reason: 'invalid',
            code: 'operation_reused',
            message: 'This operation code was already used for another change. Reload the page, then try again.',
          });
        }
        const value = await load(tx, earlier.entityId);
        return value == null ? { ok: false, reason: 'not_found' } : { ok: true, value, replayed: true };
      }

      const outcome = await run(tx);
      if ('ok' in outcome) throw new MutationRefused(outcome);
      await tx.update(businessOperations).set({ entityId: outcome.entityId }).where(thisOperation);
      const value = await load(tx, outcome.entityId);
      if (value == null) throw new Error(`load found nothing right after run (${kind}).`);
      return { ok: true, value, replayed: false };
    });
  } catch (error) {
    if (error instanceof MutationRefused) return error.failure;
    throw error;
  }
}
