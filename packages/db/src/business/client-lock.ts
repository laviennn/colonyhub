import { and, eq, exists, inArray, lte, not, or, sql, type SQL } from 'drizzle-orm';
import type { IsoDate } from '@colonyhub/content/business';
import { users } from '../schema';
import { isUuid } from '../repository';
import { getBusinessDb, type BusinessTx, type MutationFailure } from './runtime';
import { businessOperations, clientProjects, clients, invoices, leads, proposals } from './schema';

/*
 * Lock order: the client first, then what belongs to it: a proposal, its lead, a project, a retainer, a
 * deliverable or milestone, an invoice, a payment, an expense, and the link of a client last. Everything that writes one of these, or a
 * contact, an access record or a renewal, holds the row of the client, so two of them never wait for
 * each other and nothing can be added to a client while it is being anonymized. Several clients are
 * locked in the order of their ids. What a write needs to find its client it reads without a lock, and
 * reads again afterwards.
 *
 * Whoever gives someone work locks that member of the team too, at any point. So a change of a member
 * must not lock any of the above.
 */

export type ClientRecord = typeof clients.$inferSelect;

export const NOT_FOUND: MutationFailure = { ok: false, reason: 'not_found' };

export function invalid(code: string, message: string, issues?: Record<string, string>): MutationFailure {
  return { ok: false, reason: 'invalid', code, message, ...(issues && { issues }) };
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
    return invalid('client_anonymized', 'The data of this client has been deleted, so it can no longer be changed.');
  }
  return client;
}

/**
 * What makes someone a client, whatever the stage says now. It keeps the stage when a won lead is
 * opened again, and an archived client out of the prospects to anonymize. For the WHERE of a query on
 * `clients`.
 */
export function provenClient(): SQL | undefined {
  const db = getBusinessDb();
  const won = db
    .select({ id: leads.id })
    .from(leads)
    .where(and(eq(leads.clientId, clients.id), eq(leads.stage, 'menang')));
  const approved = db
    .select({ id: proposals.id })
    .from(proposals)
    .where(and(eq(proposals.clientId, clients.id), eq(proposals.status, 'disetujui')));
  return or(clients.enteredAsClient, exists(won), exists(approved), hasProject(), hasInvoice());
}

function hasProject(): SQL {
  const db = getBusinessDb();
  return exists(db.select({ id: clientProjects.id }).from(clientProjects).where(eq(clientProjects.clientId, clients.id)));
}

function hasInvoice(): SQL {
  const issued = and(eq(invoices.clientId, clients.id), eq(invoices.status, 'terbit'));
  return exists(getBusinessDb().select({ id: invoices.id }).from(invoices).where(issued));
}

/**
 * Never became a client, archived or not, and last active on that date or earlier. Someone with a project
 * or an issued invoice is never one, also when the stage was set back to `prospek` by hand. The list of whom to anonymize and
 * the check right before it both use this. For the WHERE of a query on `clients`.
 */
export function inactiveProspect(since: IsoDate): SQL | undefined {
  const neverClient = or(eq(clients.stage, 'prospek'), and(eq(clients.stage, 'arsip'), not(provenClient()!)));
  return and(neverClient, not(hasProject()), not(hasInvoice()), lte(clients.lastActivityOn, since));
}

/** The date only moves forward: an old conversation that is written down later is not a new one. */
export async function recordClientActivity(tx: BusinessTx, clientId: string, on: IsoDate): Promise<void> {
  await tx
    .update(clients)
    .set({ lastActivityOn: sql`greatest(${clients.lastActivityOn}, ${on}::date)`, updatedAt: new Date() })
    .where(eq(clients.id, clientId));
}

/** The form Postgres gives ids in, to compare or sort them as text. Null and undefined stay as they are. */
export function storedId<T extends string | null | undefined>(id: T): T {
  return (typeof id === 'string' ? id.toLowerCase() : id) as T;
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
  return owner ? null : invalid('owner_not_found', 'This owner does not exist or their account is disabled.');
}

/** The names of the fields in `next` that differ from what is stored, for the audit. */
export function changedFields(stored: Record<string, unknown>, next: Record<string, unknown>): string[] {
  return Object.keys(next).filter(
    (field) => next[field] !== undefined && JSON.stringify(next[field]) !== JSON.stringify(stored[field]),
  );
}

/**
 * Forgets what the operations on these records were sent with, because a hash of a phone number or a
 * name can be guessed back. The operation ids stay used up.
 */
export async function clearInputHashes(tx: BusinessTx, recordIds: string[]): Promise<void> {
  await tx
    .update(businessOperations)
    .set({ inputHash: 'anonymized' })
    .where(inArray(businessOperations.entityId, recordIds));
}
