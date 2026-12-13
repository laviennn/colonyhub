import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  diffResolvedSettings,
  getSettingsWarnings,
  publicSettingsPaths,
  publicSettingsPatchSchema,
  resolvePublicSettings,
  type PublicSettingsPatch,
} from '@colonyhub/content';
import {
  hasMenuPermission,
  listSettingsAudit,
  listSettingsVersions,
  markSettingsVersionSync,
  publishSettings,
  readPublishedSettings,
  readSettingsDraft,
  recordSettingsAudit,
  restoreSettings,
  saveSettingsDraft,
  type MenuAction,
  type UserRecord,
} from '@colonyhub/db';
import { notifyRepeatedSyncFailure } from '@/lib/ops-alert';
import { checkLoginRateLimit } from '@/lib/rate-limit';
import { isSameOriginMutation, readJsonBody } from '@/lib/request-guard';
import { revalidatePublicWeb } from '@/lib/revalidate-web';
import { getCurrentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

const MENU = 'site-settings';
const MAX_BODY_BYTES = 64 * 1024;
const OPERATION_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;
// Fields whose change redirects every lead: publishing them needs an explicit confirmation.
const LEAD_ROUTING_FIELDS = ['contact.whatsappDigits', 'contact.email'];

type Guarded = { ok: true; user: UserRecord; correlationId: string } | { ok: false; response: NextResponse };

function fail(status: number, error: string, extra?: Record<string, unknown>) {
  return NextResponse.json({ ok: false, error, ...extra }, { status });
}

async function guard(request: Request, action: MenuAction, mutation: boolean): Promise<Guarded> {
  const correlationId = crypto.randomUUID();
  const user = await getCurrentUser();
  if (!user) return { ok: false, response: fail(401, 'Your session has expired. Sign in again.') };
  if (mutation && !isSameOriginMutation(request)) {
    await recordSettingsAudit({ actorId: user.email, action: 'denied', result: 'denied', fields: ['origin'], versionId: null, revision: null, correlationId });
    return { ok: false, response: fail(403, 'Cross-origin requests are not allowed.') };
  }
  if (!hasMenuPermission(user, MENU, action)) {
    if (mutation) {
      await recordSettingsAudit({ actorId: user.email, action: 'denied', result: 'denied', fields: [`${MENU}:${action}`], versionId: null, revision: null, correlationId });
    }
    return { ok: false, response: fail(403, `Your role does not have ${MENU}:${action} permission.`) };
  }
  if (mutation) {
    const rl = checkLoginRateLimit(`site-settings:${user.id}`, { limit: 30, windowMs: 60_000 });
    if (!rl.allowed) {
      return { ok: false, response: fail(429, `Too many changes. Try again in ${rl.retryAfterSeconds}s.`) };
    }
  }
  return { ok: true, user, correlationId };
}

async function snapshot() {
  const [draft, published, versions, audit] = await Promise.all([
    readSettingsDraft(),
    readPublishedSettings(),
    listSettingsVersions(20),
    listSettingsAudit(30),
  ]);
  const draftResolved = resolvePublicSettings(draft.overrides);
  const publishedResolved = resolvePublicSettings(published.overrides);
  return {
    draft,
    published,
    versions,
    audit,
    warnings: getSettingsWarnings(draftResolved),
    pendingChanges: diffResolvedSettings(publishedResolved, draftResolved),
  };
}

/** Revalidates both locales after a commit, records the sync outcome, and alerts on repeated failure. */
async function syncVersion(versionId: string, actorId: string, correlationId: string) {
  const result = await revalidatePublicWeb([...publicSettingsPaths(), '/llms.txt'], { layout: true });
  const updated = await markSettingsVersionSync(
    versionId,
    result.ok ? { ok: true } : { ok: false, error: 'The public site did not confirm revalidation.' },
    { actorId, correlationId },
  );
  if (updated && updated.syncStatus === 'failed') {
    const alert = await notifyRepeatedSyncFailure({
      versionId: updated.id,
      versionNo: updated.versionNo,
      syncAttempts: updated.syncAttempts,
      actorId,
      correlationId,
      error: updated.lastSyncError,
    });
    if (alert.triggered) {
      await recordSettingsAudit({
        actorId,
        action: 'sync_alert',
        result: alert.ok ? 'ok' : 'error',
        fields: [alert.channel],
        versionId: updated.id,
        revision: null,
        correlationId,
      });
    }
  }
  return updated;
}

export async function GET(request: Request) {
  const g = await guard(request, 'view', false);
  if (!g.ok) return g.response;
  try {
    return NextResponse.json({ ok: true, ...(await snapshot()) });
  } catch {
    return fail(500, 'Could not load site settings. Try again.', { correlationId: g.correlationId });
  }
}

/** Save draft: { patch, expectedRevision }. Needs site-settings:edit. No public effect. */
export async function PATCH(request: Request) {
  const g = await guard(request, 'edit', true);
  if (!g.ok) return g.response;

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return fail(body.status, body.error);
  const { patch, expectedRevision } = (body.value ?? {}) as { patch?: unknown; expectedRevision?: unknown };
  if (!Number.isInteger(expectedRevision)) return fail(400, 'expectedRevision is required.');
  const parsed = publicSettingsPatchSchema.safeParse(patch);
  if (!parsed.success) {
    return fail(400, 'Some fields are not valid.', {
      issues: parsed.error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
  }

  try {
    const res = await saveSettingsDraft(parsed.data as PublicSettingsPatch, expectedRevision as number, {
      actorId: g.user.email,
      correlationId: g.correlationId,
    });
    if (!res.ok) {
      return fail(409, 'Someone else saved changes first. Your edits are kept: reload the latest draft, then save again.', {
        conflict: true,
        ...(await snapshot()),
      });
    }
    return NextResponse.json({ ok: true, ...(await snapshot()) });
  } catch {
    return fail(500, 'Could not save the draft. Nothing was changed.', { correlationId: g.correlationId });
  }
}

/**
 * { action: 'publish', expectedRevision, operationId, confirmLeadRouting? }
 * { action: 'restore', versionId | 'defaults', expectedRevision, operationId }
 * { action: 'retry_sync', versionId }
 * All need site-settings:publish.
 */
export async function POST(request: Request) {
  const g = await guard(request, 'publish', true);
  if (!g.ok) return g.response;

  const body = await readJsonBody(request, MAX_BODY_BYTES);
  if (!body.ok) return fail(body.status, body.error);
  const input = (body.value ?? {}) as {
    action?: unknown;
    expectedRevision?: unknown;
    operationId?: unknown;
    versionId?: unknown;
    confirmLeadRouting?: unknown;
  };
  const ctx = { actorId: g.user.email, correlationId: g.correlationId };

  try {
    if (input.action === 'retry_sync') {
      const published = await readPublishedSettings();
      if (typeof input.versionId !== 'string' || published.version?.id !== input.versionId) {
        return fail(409, 'Only the currently published version can be re-synced.', await snapshot());
      }
      const version = await syncVersion(input.versionId, ctx.actorId, ctx.correlationId);
      return NextResponse.json({ ok: true, version, ...(await snapshot()) });
    }

    if (input.action !== 'publish' && input.action !== 'restore') return fail(400, 'Unknown action.');
    if (!Number.isInteger(input.expectedRevision)) return fail(400, 'expectedRevision is required.');
    if (typeof input.operationId !== 'string' || !OPERATION_ID_RE.test(input.operationId)) {
      return fail(400, 'operationId is required.');
    }

    let result;
    if (input.action === 'publish') {
      const current = await snapshot();
      const routing = current.pendingChanges.filter((c) => LEAD_ROUTING_FIELDS.includes(c.field));
      if (routing.length > 0 && input.confirmLeadRouting !== true) {
        return fail(428, 'This publish changes where leads are sent. Confirm the new WhatsApp number or email first.', {
          confirmRequired: routing,
          ...current,
        });
      }
      result = await publishSettings(input.expectedRevision as number, input.operationId, ctx);
    } else {
      if (typeof input.versionId !== 'string') return fail(400, 'versionId is required.');
      result = await restoreSettings(input.versionId, input.expectedRevision as number, input.operationId, ctx);
    }

    if (!result.ok) {
      if (result.reason === 'not_found') return fail(404, 'That version no longer exists.', await snapshot());
      return fail(409, 'The draft changed since you reviewed it. Review the latest changes, then publish again.', {
        conflict: true,
        ...(await snapshot()),
      });
    }

    // The version is committed; a failed revalidation leaves it 'failed' and retryable, never lost.
    const version = result.replayed ? result.value : await syncVersion(result.value.id, ctx.actorId, ctx.correlationId);
    return NextResponse.json({ ok: true, replayed: Boolean(result.replayed), version, ...(await snapshot()) });
  } catch {
    return fail(500, 'Could not complete the request. The published version did not change.', {
      correlationId: g.correlationId,
    });
  }
}
