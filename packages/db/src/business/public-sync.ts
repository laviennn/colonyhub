import { inArray, ne, sql } from 'drizzle-orm';
import { getBusinessDb, type BusinessTx } from './runtime';
import { publicSyncJobs, type PublicSyncReason } from './schema';
import { errorName } from './worker-runs';

/** Notes, in the transaction that changes what the public site shows, that the site has to hear about it. */
export async function enqueuePublicSync(tx: BusinessTx, reason: PublicSyncReason): Promise<void> {
  await tx.insert(publicSyncJobs).values({ reason });
}

/**
 * Tells the site once, whatever number of jobs waits, and closes them all. When that fails they stay for
 * the next run, and `attempts` says how often the oldest one was tried. A job that is added meanwhile is
 * not closed: what it stands for may not be in the answer of the site yet.
 */
export async function flushPublicSync(
  send: () => Promise<{ ok: boolean }>,
): Promise<{ sent: number; failed: number; attempts: number }> {
  const db = getBusinessDb();
  const waiting = await db.select({ id: publicSyncJobs.id }).from(publicSyncJobs).where(ne(publicSyncJobs.status, 'terkirim'));
  if (waiting.length === 0) return { sent: 0, failed: 0, attempts: 0 };
  let lastError: string | null = null;
  try {
    if (!(await send()).ok) lastError = 'revalidation_failed';
  } catch (error) {
    lastError = errorName(error);
  }
  const updatedAt = new Date();
  const closed = await db
    .update(publicSyncJobs)
    .set({
      status: lastError ? 'gagal' : 'terkirim',
      attempts: sql`${publicSyncJobs.attempts} + 1`,
      lastError,
      sentAt: lastError ? null : updatedAt,
      updatedAt,
    })
    .where(inArray(publicSyncJobs.id, waiting.map(({ id }) => id)))
    .returning({ attempts: publicSyncJobs.attempts });
  const count = closed.length;
  return { sent: lastError ? 0 : count, failed: lastError ? count : 0, attempts: Math.max(...closed.map(({ attempts }) => attempts)) };
}
