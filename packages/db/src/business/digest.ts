import { and, asc, eq, lt, or, sql } from 'drizzle-orm';
import type { IsoDate } from '@colonyhub/content/business';
import { hydratePostgresUser, isUuid, writeAccountAudit } from '../repository';
import { users } from '../schema';
import { listAttentionItems, type AttentionItem } from './attention';
import { getBusinessDb } from './runtime';
import { dailyDigests } from './schema';
import { errorName } from './worker-runs';

export interface Mailer {
  /** The same `idempotencyKey` twice is one email. */
  send(input: {
    to: string;
    subject: string;
    text: string;
    html: string;
    idempotencyKey: string;
  }): Promise<{ id: string }>;
}

export type DigestContent = { subject: string; text: string; html: string };
export type RenderDigest = (input: { today: IsoDate; items: AttentionItem[]; adminUrl: string }) => DigestContent;

const MAX_ATTEMPTS = 3;
/** Whoever wrote `mengirim` this long ago has died. */
const TAKE_OVER_MS = 10 * 60 * 1000;
/** A daily job gets 8 seconds. Whoever is not reached in time counts as failed and is next in the following run. */
const START_UNTIL_MS = 4_000;

/**
 * Sends everyone who wants it what needs them today, by their own permissions. Safe to run again and
 * twice at once: the row of the day is claimed before anything is sent.
 */
export async function sendDailyDigests(input: {
  today: IsoDate;
  now: Date;
  mailer: Mailer;
  adminUrl: string;
  render: RenderDigest;
}): Promise<{ sent: number; empty: number; failed: number }> {
  const { today, now, mailer, adminUrl, render } = input;
  const result = { sent: 0, empty: 0, failed: 0 };
  const startedAt = performance.now();
  const wanted = and(eq(users.status, 'active'), eq(users.digestEnabled, true));
  const recipients = await getBusinessDb().select({ id: users.id }).from(users).where(wanted).orderBy(asc(users.createdAt), asc(users.id));

  for (const { id } of recipients) {
    if (performance.now() - startedAt > START_UNTIL_MS) {
      if (await isWaiting(today, id)) result.failed += 1;
      continue;
    }
    const attempt = await claim(today, id, now);
    if (attempt === null) continue;
    const finish = (values: Pick<typeof dailyDigests.$inferInsert, 'status' | 'providerId' | 'sentAt'>) =>
      getBusinessDb()
        .update(dailyDigests)
        .set({ ...values, updatedAt: now })
        // Someone who took over has raised the number, and the row is theirs.
        .where(and(isRow(today, id), eq(dailyDigests.status, 'mengirim'), eq(dailyDigests.attempts, attempt)));
    try {
      // Read now, because an account can be disabled or lose a menu while the others are sent.
      const [row] = await getBusinessDb().select().from(users).where(and(eq(users.id, id), wanted));
      const items = row ? await listAttentionItems({ today, now, subject: await hydratePostgresUser(row) }) : [];
      if (!row || items.length === 0) {
        await finish({ status: 'kosong' });
        result.empty += 1;
        continue;
      }
      const sent = await mailer.send({
        to: row.email,
        ...render({ today, items, adminUrl }),
        idempotencyKey: `digest-${today}-${id}`,
      });
      await finish({ status: 'terkirim', providerId: sent.id, sentAt: now });
      result.sent += 1;
    } catch (error) {
      // Never the message: it can quote an address.
      console.error(`[digest] ${JSON.stringify({ event: 'digest_failed', attempt, name: errorName(error) })}`);
      result.failed += 1;
      await finish({ status: 'gagal' });
    }
  }
  return result;
}

const isRow = (today: IsoDate, recipientId: string) =>
  and(eq(dailyDigests.digestOn, today), eq(dailyDigests.recipientId, recipientId));

/** The number of this attempt, or null when it was sent, is being sent, or has failed too often. */
async function claim(today: IsoDate, recipientId: string, now: Date): Promise<number | null> {
  const [row] = await getBusinessDb()
    .insert(dailyDigests)
    .values({ digestOn: today, recipientId, status: 'mengirim', attempts: 1, createdAt: now, updatedAt: now })
    .onConflictDoUpdate({
      target: [dailyDigests.digestOn, dailyDigests.recipientId],
      set: { status: 'mengirim', attempts: sql`${dailyDigests.attempts} + 1`, updatedAt: now },
      setWhere: and(
        lt(dailyDigests.attempts, MAX_ATTEMPTS),
        or(
          eq(dailyDigests.status, 'gagal'),
          and(
            eq(dailyDigests.status, 'mengirim'),
            sql`${dailyDigests.updatedAt} <= ${new Date(now.getTime() - TAKE_OVER_MS).toISOString()}::timestamptz`,
          ),
        ),
      ),
    })
    .returning({ attempts: dailyDigests.attempts });
  return row?.attempts ?? null;
}

async function isWaiting(today: IsoDate, recipientId: string): Promise<boolean> {
  const [row] = await getBusinessDb().select({ status: dailyDigests.status }).from(dailyDigests).where(isRow(today, recipientId));
  return !row || row.status === 'gagal';
}

export async function isDigestEnabled(userId: string): Promise<boolean> {
  const [row] = await getBusinessDb().select({ enabled: users.digestEnabled }).from(users).where(eq(users.id, userId));
  return row?.enabled ?? false;
}

/** Only for the account of whoever asks. */
export async function setDigestEnabled(userId: string, enabled: boolean): Promise<void> {
  if (!isUuid(userId)) return;
  await getBusinessDb().transaction(async (tx) => {
    const changed = await tx
      .update(users)
      .set({ digestEnabled: enabled, updatedAt: new Date() })
      .where(and(eq(users.id, userId), sql`${users.digestEnabled} <> ${enabled}`))
      .returning({ id: users.id });
    if (changed.length === 0) return;
    await writeAccountAudit(tx, { actor: { id: userId }, action: 'account.change_digest', userId, fields: ['digest_enabled'] });
  });
}
