import { and, eq, sql } from 'drizzle-orm';
import type { IsoDate } from '@colonyhub/content/business';
import { users } from '../schema';
import { isUuid } from '../repository';
import type { BusinessTx, MutationFailure } from './runtime';
import { clients } from './schema';

/*
 * Lock order: the client first, then what belongs to it. Everything that writes a lead, a contact, an
 * access record or a renewal of a client holds the row of that client, so two of them never wait for
 * each other and nothing can be added to a client while it is being anonymized. Several clients are
 * locked in the order of their ids.
 */

export type ClientRecord = typeof clients.$inferSelect;

export const NOT_FOUND: MutationFailure = { ok: false, reason: 'not_found' };

export function invalid(code: string, message: string): MutationFailure {
  return { ok: false, reason: 'invalid', code, message };
}

export function conflict(currentRevision: number): MutationFailure {
  return { ok: false, reason: 'conflict', currentRevision };
}

export async function lockClient(tx: BusinessTx, clientId: string): Promise<ClientRecord | null> {
  if (!isUuid(clientId)) return null;
  const [client] = await tx.select().from(clients).where(eq(clients.id, clientId)).for('no key update');
  return client ?? null;
}

/** An anonymized client stays as a number in the statistics. Nothing may be written to it again. */
export async function lockEditableClient(
  tx: BusinessTx,
  clientId: string,
): Promise<ClientRecord | MutationFailure> {
  const client = await lockClient(tx, clientId);
  if (!client) return NOT_FOUND;
  if (client.anonymizedAt) {
    return invalid('client_anonymized', 'Data klien ini sudah dihapus, jadi tidak bisa diubah lagi.');
  }
  return client;
}

/** The date only moves forward: an old conversation that is written down later is not a new one. */
export async function recordClientActivity(tx: BusinessTx, clientId: string, on: IsoDate): Promise<void> {
  await tx
    .update(clients)
    .set({ lastActivityOn: sql`greatest(${clients.lastActivityOn}, ${on}::date)`, updatedAt: new Date() })
    .where(eq(clients.id, clientId));
}

/** Null when this person can become the owner of a record. Keeping the stored owner needs no check. */
export async function refuseOwner(tx: BusinessTx, ownerId: string): Promise<MutationFailure | null> {
  const [owner] = isUuid(ownerId)
    ? await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, ownerId), eq(users.status, 'active')))
        .for('key share')
    : [];
  return owner ? null : invalid('owner_not_found', 'Penanggung jawab ini tidak ada atau akunnya nonaktif.');
}

/** The names of the fields in `next` that differ from what is stored, for the audit. */
export function changedFields(stored: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(next).filter(
    (field) => next[field] !== undefined && JSON.stringify(next[field]) !== JSON.stringify(stored[field]),
  );
}
