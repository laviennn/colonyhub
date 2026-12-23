import crypto from 'node:crypto';
import { getPublicWebUrl } from './revalidate-web';

export type RepeatedSyncFailureInput = {
  versionId: string;
  versionNo: number;
  syncAttempts: number;
  actorId: string;
  correlationId: string;
  error: string | null;
};

export type OpsAlertPayload = {
  event: 'site_settings.sync_repeated_failure';
  severity: 'warning';
  service: 'colonyhub-command-center';
  versionId: string;
  versionNo: number;
  syncAttempts: number;
  threshold: number;
  actorId: string;
  correlationId: string;
  publicWebOrigin: string;
  error: string;
  timestamp: string;
};

export type DailyJobsAlertPayload = {
  event: 'business_daily.failed';
  severity: 'warning';
  service: 'colonyhub-command-center';
  /** Names from DAILY_JOBS. What went wrong is in worker_runs, and nothing here is about a client. */
  failedJobs: string[];
  correlationId: string;
  timestamp: string;
};

export type OpsAlertOutcome = {
  triggered: boolean;
  channel: 'webhook' | 'log_only' | 'invalid_config';
  ok: boolean;
  status?: number;
};

const DEFAULT_THRESHOLD = 2;

export function getSyncFailureAlertThreshold(): number {
  const raw = Number.parseInt(process.env.OPS_ALERT_SYNC_FAILURE_THRESHOLD ?? '', 10);
  if (!Number.isFinite(raw)) return DEFAULT_THRESHOLD;
  return Math.max(1, Math.min(10, raw));
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return 'unknown';
  }
}

export function parseAlertWebhookUrl(raw: string | undefined, isProduction: boolean): URL | null {
  const trimmed = raw?.trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) return null;
  if (parsed.protocol === 'https:') return parsed;
  // Local HTTP webhook is permitted only outside production (for local/E2E verification).
  if (!isProduction && parsed.protocol === 'http:' && (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
    return parsed;
  }
  return null;
}

export function buildRepeatedSyncFailurePayload(input: RepeatedSyncFailureInput, threshold: number): OpsAlertPayload {
  return {
    event: 'site_settings.sync_repeated_failure',
    severity: 'warning',
    service: 'colonyhub-command-center',
    versionId: input.versionId,
    versionNo: input.versionNo,
    syncAttempts: input.syncAttempts,
    threshold,
    actorId: input.actorId,
    correlationId: input.correlationId,
    publicWebOrigin: safeOrigin(getPublicWebUrl()),
    error: (input.error ?? 'Revalidation failed').replace(/[\u0000-\u001f\u007f]/g, ' ').slice(0, 300),
    timestamp: new Date().toISOString(),
  };
}

/**
 * Emits a structured operational alert when Site Settings revalidation fails repeatedly (OWASP A09).
 * Payload and logs never include session tokens, cookies, or secrets.
 */
export async function notifyRepeatedSyncFailure(input: RepeatedSyncFailureInput): Promise<OpsAlertOutcome> {
  const threshold = getSyncFailureAlertThreshold();
  if (input.syncAttempts < threshold) {
    return { triggered: false, channel: 'log_only', ok: true };
  }

  return deliverAlert(buildRepeatedSyncFailurePayload(input, threshold));
}

/** Every failed run is reported, because the next one is hours away or never comes. */
export async function notifyDailyJobsFailure(input: { failedJobs: string[]; correlationId: string }): Promise<OpsAlertOutcome> {
  return deliverAlert({
    event: 'business_daily.failed',
    severity: 'warning',
    service: 'colonyhub-command-center',
    failedJobs: input.failedJobs,
    correlationId: input.correlationId,
    timestamp: new Date().toISOString(),
  });
}

/** How often the public site may miss a change to the portfolio or testimonials before someone hears of it. */
const PUBLIC_SYNC_ALERT_AT = 3;

/** One alert, at the third failure in a row. The worker goes on trying after that. */
export async function notifyPublicSyncFailure({ attempts, failed }: { attempts: number; failed: number }): Promise<void> {
  if (failed === 0 || attempts !== PUBLIC_SYNC_ALERT_AT) return;
  await deliverAlert({
    event: 'public_sync.repeated_failure',
    severity: 'warning',
    service: 'colonyhub-command-center',
    attempts,
    waitingJobs: failed,
    correlationId: crypto.randomUUID(),
    publicWebOrigin: safeOrigin(getPublicWebUrl()),
    timestamp: new Date().toISOString(),
  });
}

async function deliverAlert(payload: { event: string; correlationId: string } & Record<string, unknown>): Promise<OpsAlertOutcome> {
  const body = JSON.stringify(payload);
  console.error(`[ops-alert] ${body}`);

  const rawWebhook = process.env.OPS_ALERT_WEBHOOK_URL?.trim();
  if (!rawWebhook) {
    return { triggered: true, channel: 'log_only', ok: true };
  }

  const webhook = parseAlertWebhookUrl(rawWebhook, process.env.VERCEL_ENV === 'production');
  if (!webhook) {
    console.error('[ops-alert] OPS_ALERT_WEBHOOK_URL rejected (must be HTTPS without credentials in production)');
    return { triggered: true, channel: 'invalid_config', ok: false };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'User-Agent': 'colonyhub-command-center/1.0',
    'x-colonyhub-event': payload.event,
    'x-colonyhub-correlation-id': payload.correlationId,
  };

  const signingSecret = process.env.OPS_ALERT_WEBHOOK_SECRET?.trim();
  if (signingSecret) {
    const digest = crypto.createHmac('sha256', signingSecret).update(body).digest('hex');
    headers['x-colonyhub-signature'] = `sha256=${digest}`;
  }

  try {
    const res = await fetch(webhook, {
      method: 'POST',
      headers,
      body,
      cache: 'no-store',
      signal: AbortSignal.timeout(5000),
    });
    return { triggered: true, channel: 'webhook', ok: res.ok, status: res.status };
  } catch {
    return { triggered: true, channel: 'webhook', ok: false };
  }
}
