import { and, eq, inArray, sql } from 'drizzle-orm';
import type { IsoDate } from '@colonyhub/content/business';
import { inactiveProspect, invalid, lockClient, NOT_FOUND } from './client-lock';
import { runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import {
  businessOperations,
  clientAccessRecords,
  clientContacts,
  clients,
  leadActivities,
  leads,
  renewals,
} from './schema';

/**
 * Work that has to end first. One true answer refuses the request with `has_active_work`. Phase 4 adds
 * projects that run or are paused, phase 5 active or paused retainers and invoices with an open amount.
 */
const ACTIVE_WORK_CHECKS: readonly ((tx: BusinessTx, clientId: string) => Promise<boolean>)[] = [];

/** Gives the ids of the records it touched, because the operations that wrote them are cleared too. */
type AnonymizeStep = (tx: BusinessTx, clientId: string) => Promise<string[]>;

const idsOf = (rows: { id: string }[]) => rows.map(({ id }) => id);
const nextRevision = (column: typeof leads.revision | typeof renewals.revision | typeof clients.revision) =>
  sql`${column} + 1`;

/**
 * They run in this order, in one transaction, while the client is locked. Whoever writes to a client
 * must hold that lock as well, or a step could miss a new row. A phase that stores something about a
 * client adds its step before `clearClient`: 3 proposals and review links, 4 projects, 5 retainers and
 * payments, 6 content, 7 reports, portfolio and testimonials.
 */
const ANONYMIZE_STEPS: readonly AnonymizeStep[] = [
  removeContacts,
  removeActivities,
  clearLeads,
  clearAccessRecords,
  clearRenewals,
  clearClient,
];

async function removeContacts(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx.delete(clientContacts).where(eq(clientContacts.clientId, clientId)).returning({ id: clientContacts.id }),
  );
}

async function removeActivities(tx: BusinessTx, clientId: string): Promise<string[]> {
  const ofClient = tx.select({ id: leads.id }).from(leads).where(eq(leads.clientId, clientId));
  return idsOf(
    await tx.delete(leadActivities).where(inArray(leadActivities.leadId, ofClient)).returning({ id: leadActivities.id }),
  );
}

/** Source, stage, furthest stage and dates stay, so the numbers per source do not change. */
async function clearLeads(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx
      .update(leads)
      .set({
        title: 'Prospek terhapus',
        sourceDetail: null,
        units: [],
        nextAction: null,
        nextActionOn: null,
        ownerId: null,
        // A lost lead must have a reason.
        lostReason: sql`case when ${leads.stage} = 'kalah' then 'Terhapus' end`,
        revision: nextRevision(leads.revision),
        updatedAt: new Date(),
      })
      .where(eq(leads.clientId, clientId))
      .returning({ id: leads.id }),
  );
}

async function clearAccessRecords(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx
      .update(clientAccessRecords)
      .set({
        serviceName: 'Akses terhapus',
        accountHint: null,
        holderName: 'Terhapus',
        vaultReference: null,
        updatedAt: new Date(),
      })
      .where(eq(clientAccessRecords.clientId, clientId))
      .returning({ id: clientAccessRecords.id }),
  );
}

/** They are stopped as well: without a name nobody could act on a reminder. */
async function clearRenewals(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx
      .update(renewals)
      .set({
        name: 'Perpanjangan terhapus',
        vendor: null,
        status: 'dihentikan',
        revision: nextRevision(renewals.revision),
        updatedAt: new Date(),
      })
      .where(eq(renewals.clientId, clientId))
      .returning({ id: renewals.id }),
  );
}

async function clearClient(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx
      .update(clients)
      .set({
        name: 'Klien terhapus',
        industry: null,
        website: null,
        billingName: null,
        billingAddress: null,
        taxId: null,
        firstSourceDetail: null,
        ownerId: null,
        notes: null,
        anonymizedAt: new Date(),
        revision: nextRevision(clients.revision),
        updatedAt: new Date(),
      })
      .where(eq(clients.id, clientId))
      .returning({ id: clients.id }),
  );
}

/**
 * Removes the personal data of a client for good. The rows that statistics and billing need stay.
 * Asking again for the same client succeeds and changes nothing.
 *
 * With `inactiveSince` it only takes someone `listClients({ inactiveSince })` would still give, because
 * the list on the screen of the user can be older than the last activity.
 */
export async function anonymizeClient(
  id: string,
  actor: Actor,
  operationId: string,
  { inactiveSince }: { inactiveSince?: IsoDate } = {},
): Promise<MutationResult<{ clientId: string }>> {
  return runMutation({
    actor,
    operationId,
    kind: 'client.anonymize',
    // Without the date itself: the server works it out, so it can differ between a request and its retry.
    input: { id, onlyInactive: inactiveSince === undefined ? undefined : true },
    run: async (tx) => {
      const client = await lockClient(tx, id);
      if (!client) return NOT_FOUND;
      const clientId = client.id;
      if (client.anonymizedAt) return { entityId: clientId };
      if (inactiveSince !== undefined) {
        const [inactive] = await tx
          .select({ id: clients.id })
          .from(clients)
          .where(and(eq(clients.id, clientId), inactiveProspect(inactiveSince)));
        if (!inactive) {
          return invalid(
            'not_inactive',
            'Datanya tidak dihapus: orang ini punya aktivitas dalam 12 bulan terakhir atau pernah menjadi klien.',
          );
        }
      }
      for (const hasActiveWork of ACTIVE_WORK_CHECKS) {
        if (await hasActiveWork(tx, clientId)) {
          return invalid(
            'has_active_work',
            'Klien ini masih punya proyek, retainer, atau invoice yang belum selesai. Selesaikan dulu, lalu coba lagi.',
          );
        }
      }
      const recordIds: string[] = [];
      for (const step of ANONYMIZE_STEPS) recordIds.push(...(await step(tx, clientId)));
      // A hash of a phone number or a name can be guessed back. The ids stay used up.
      await tx
        .update(businessOperations)
        .set({ inputHash: 'anonymized' })
        .where(inArray(businessOperations.entityId, recordIds));
      await writeAudit(tx, { actor, action: 'client.anonymize', entityType: 'client', entityId: clientId });
      return { entityId: clientId };
    },
    load: async (_tx, clientId) => ({ clientId }),
  });
}
