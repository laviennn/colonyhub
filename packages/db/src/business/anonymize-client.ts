import { and, eq, inArray, isNull, ne, notInArray, sql } from 'drizzle-orm';
import { OPEN_PROJECT_STATUSES, type ClientLocale, type IsoDate, type Model } from '@colonyhub/content/business';
import { clearCampaigns, hasOpenPlacement, removeContentItems } from './anonymize-social';
import { contentHash } from './canonical-json';
import { clearInputHashes, inactiveProspect, invalid, lockClient, NOT_FOUND } from './client-lock';
import { openAmount, passthroughBalances } from './finance-shared';
import { runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import { clearPortfolio } from './showcase';
import { clearTestimonials } from './testimonials';
import {
  clientAccessRecords,
  clientContacts,
  clientProjects,
  clientReports,
  clients,
  expenses,
  invoices,
  leadActivities,
  leads,
  payments,
  projectCycles,
  projectDeliverables,
  projectLinks,
  projectMilestones,
  projectReviewPoints,
  proposals,
  proposalVersions,
  renewals,
  retainers,
  reviewDecisions,
  reviewLinks,
} from './schema';

/** Work that has to end first. One true answer refuses the request with `has_active_work`. */
const ACTIVE_WORK_CHECKS: readonly ((tx: BusinessTx, clientId: string) => Promise<boolean>)[] = [
  hasOpenProject,
  hasRunningRetainer,
  hasOpenInvoice,
  hasOpenPlacement,
  hasPassthroughMoney,
];

/** Money of the client that was not spent or paid back. Nothing could be recorded about it afterwards. */
async function hasPassthroughMoney(tx: BusinessTx, clientId: string): Promise<boolean> {
  return (await passthroughBalances(tx, { clientId })).some(({ balance }) => balance !== 0);
}

async function hasOpenProject(tx: BusinessTx, clientId: string): Promise<boolean> {
  const [open] = await tx
    .select({ id: clientProjects.id })
    .from(clientProjects)
    .where(and(eq(clientProjects.clientId, clientId), inArray(clientProjects.status, [...OPEN_PROJECT_STATUSES])))
    .limit(1);
  return open !== undefined;
}

async function hasRunningRetainer(tx: BusinessTx, clientId: string): Promise<boolean> {
  const [running] = await tx
    .select({ id: retainers.id })
    .from(retainers)
    .where(and(eq(retainers.clientId, clientId), inArray(retainers.status, ['aktif', 'jeda'])))
    .limit(1);
  return running !== undefined;
}

async function hasOpenInvoice(tx: BusinessTx, clientId: string): Promise<boolean> {
  const [open] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.clientId, clientId), sql`${openAmount()} > 0`))
    .limit(1);
  return open !== undefined;
}

/** Gives the ids of the records it touched, because the operations that wrote them are cleared too. */
type AnonymizeStep = (tx: BusinessTx, clientId: string) => Promise<string[]>;

const idsOf = (rows: { id: string }[]) => rows.map(({ id }) => id);
const nextRevision = (
  column:
    | typeof leads.revision
    | typeof proposals.revision
    | typeof clientProjects.revision
    | typeof projectDeliverables.revision
    | typeof projectMilestones.revision
    | typeof projectReviewPoints.revision
    | typeof projectCycles.revision
    | typeof renewals.revision
    | typeof retainers.revision
    | typeof invoices.revision
    | typeof clients.revision,
) => sql`${column} + 1`;

/**
 * They run in this order, in one transaction, while the client is locked. Whoever writes to a client
 * must hold that lock as well, or a step could miss a new row. A phase that stores something about a
 * client adds its step before `clearClient`. The rows are locked in the order that client-lock.ts gives.
 */
const ANONYMIZE_STEPS: readonly AnonymizeStep[] = [
  removeContacts,
  removeActivities,
  clearProposals,
  clearLeads,
  clearProjects,
  clearRetainers,
  clearInvoices,
  removeContentItems,
  clearCampaigns,
  removeReports,
  clearPortfolio,
  clearTestimonials,
  clearReviewLinks,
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

/**
 * What was never sent goes. What was sent stays as it was sent, because invoices are based on it, and
 * the last version takes the place of changes that the client never got.
 */
async function clearProposals(tx: BusinessTx, clientId: string): Promise<string[]> {
  const unsent = await tx
    .delete(proposals)
    .where(and(eq(proposals.clientId, clientId), eq(proposals.currentVersion, 0)))
    .returning({ id: proposals.id });
  const sent = await tx
    .update(proposals)
    .set({
      title: sql<string>`${proposalVersions.contentJson}->>'title'`,
      model: sql<Model>`${proposalVersions.contentJson}->>'model'`,
      locale: sql<ClientLocale>`${proposalVersions.contentJson}->>'locale'`,
      draftJson: sql`${proposalVersions.contentJson}`,
      revision: nextRevision(proposals.revision),
      updatedAt: new Date(),
    })
    .from(proposalVersions)
    .where(
      and(
        eq(proposals.clientId, clientId),
        eq(proposalVersions.proposalId, proposals.id),
        eq(proposalVersions.versionNo, proposals.currentVersion),
      ),
    )
    .returning({ id: proposals.id });
  return [...idsOf(unsent), ...idsOf(sent)];
}

/**
 * Closes every link, whatever its kind. The snapshot of a proposal stays with its versions, and who
 * answered stays when the proposal was approved, because that is the proof of the agreement. Everything
 * else that a client read or typed goes.
 */
async function clearReviewLinks(tx: BusinessTx, clientId: string): Promise<string[]> {
  const now = new Date();
  const ofClient = eq(reviewLinks.clientId, clientId);
  const all = await tx
    .update(reviewLinks)
    .set({
      revokedAt: sql`coalesce(${reviewLinks.revokedAt}, ${now.toISOString()}::timestamptz)`,
      revokeReason: sql`coalesce(${reviewLinks.revokeReason}, 'manual')`,
      updatedAt: now,
    })
    .where(ofClient)
    .returning({ id: reviewLinks.id });
  await tx
    .update(reviewLinks)
    .set({ snapshotJson: {}, snapshotHash: contentHash({}) })
    .where(and(ofClient, ne(reviewLinks.kind, 'proposal')));
  const proof = tx
    .select({ id: reviewLinks.id })
    .from(reviewLinks)
    .innerJoin(proposals, eq(proposals.id, reviewLinks.targetId))
    .where(and(ofClient, eq(reviewLinks.kind, 'proposal'), eq(proposals.status, 'disetujui')));
  await tx
    .update(reviewDecisions)
    .set({ decidedByName: 'Terhapus', note: null, payloadJson: null, updatedAt: now })
    .where(
      and(
        inArray(reviewDecisions.linkId, tx.select({ id: reviewLinks.id }).from(reviewLinks).where(ofClient)),
        notInArray(reviewDecisions.linkId, proof),
      ),
    );
  return idsOf(all);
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

/**
 * The name, notes, links and what the client wrote go, also what was noted down for a month and the
 * titles of what was added by hand. The work itself stays with its dates and amounts, because invoices
 * are based on it. What came from the proposal keeps its title: the proposal stays too.
 */
async function clearProjects(tx: BusinessTx, clientId: string): Promise<string[]> {
  const updatedAt = new Date();
  const ofClient = tx.select({ id: clientProjects.id }).from(clientProjects).where(eq(clientProjects.clientId, clientId));
  const cleared = await tx
    .update(clientProjects)
    .set({
      name: 'Proyek terhapus',
      notes: null,
      // A cancelled project must have a reason.
      cancelReason: sql`case when ${clientProjects.status} = 'batal' then 'Terhapus' end`,
      revision: nextRevision(clientProjects.revision),
      updatedAt,
    })
    .where(eq(clientProjects.clientId, clientId))
    .returning({ id: clientProjects.id });
  const deliverables = await tx
    .update(projectDeliverables)
    .set({
      title: sql`case when ${projectDeliverables.sourceScopeId} is null then 'Deliverable terhapus' else ${projectDeliverables.title} end`,
      linkUrl: null,
      clientNote: null,
      revision: nextRevision(projectDeliverables.revision),
      updatedAt,
    })
    .where(inArray(projectDeliverables.projectId, ofClient))
    .returning({ id: projectDeliverables.id });
  const cycles = await tx
    .update(projectCycles)
    .set({ focus: '', summary: null, revision: nextRevision(projectCycles.revision), updatedAt })
    .where(inArray(projectCycles.projectId, ofClient))
    .returning({ id: projectCycles.id });
  const links = await tx
    .delete(projectLinks)
    .where(inArray(projectLinks.projectId, ofClient))
    .returning({ id: projectLinks.id });
  const reviewPoints = await tx
    .update(projectReviewPoints)
    .set({ title: 'Titik review terhapus', revision: nextRevision(projectReviewPoints.revision), updatedAt })
    .where(inArray(projectReviewPoints.projectId, ofClient))
    .returning({ id: projectReviewPoints.id });
  await tx
    .update(projectMilestones)
    .set({ title: 'Milestone terhapus', revision: nextRevision(projectMilestones.revision), updatedAt })
    .where(
      and(
        inArray(projectMilestones.projectId, ofClient),
        isNull(projectMilestones.sourceMilestoneId),
        isNull(projectMilestones.sourceInstallmentId),
      ),
    );
  // All of them, for the hash of what someone typed.
  const milestones = await tx
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(inArray(projectMilestones.projectId, ofClient));
  return idsOf([...cleared, ...deliverables, ...cycles, ...links, ...milestones, ...reviewPoints]);
}

/** One that still waits can never start. The lines stay, because invoices were made from them. */
async function clearRetainers(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx
      .update(retainers)
      .set({ name: 'Retainer terhapus', status: 'selesai', revision: nextRevision(retainers.revision), updatedAt: new Date() })
      .where(eq(retainers.clientId, clientId))
      .returning({ id: retainers.id }),
  );
}

/**
 * A draft that was never issued is cancelled. What was issued stays as it is, with its payments, the
 * expenses and their proofs, because the bookkeeping has to be kept. Only what someone typed about them
 * goes from the stored operations.
 */
async function clearInvoices(tx: BusinessTx, clientId: string): Promise<string[]> {
  const updatedAt = new Date();
  const ofClient = eq(invoices.clientId, clientId);
  const drafts = and(ofClient, isNull(invoices.number));
  await tx
    .update(projectMilestones)
    .set({ invoiceId: null, updatedAt })
    .where(inArray(projectMilestones.invoiceId, tx.select({ id: invoices.id }).from(invoices).where(drafts)));
  await tx
    .update(invoices)
    .set({ status: 'batal', voidReason: 'Terhapus', notes: null, revision: nextRevision(invoices.revision), updatedAt })
    .where(drafts);
  const all = await tx.select({ id: invoices.id }).from(invoices).where(ofClient);
  const received = await tx
    .select({ id: payments.id })
    .from(payments)
    .innerJoin(invoices, eq(invoices.id, payments.invoiceId))
    .where(ofClient);
  const spent = await tx.select({ id: expenses.id }).from(expenses).where(eq(expenses.clientId, clientId));
  return idsOf([...all, ...received, ...spent]);
}

/** A report has nothing that the bookkeeping needs. Its link is closed and emptied with the others. */
async function removeReports(tx: BusinessTx, clientId: string): Promise<string[]> {
  return idsOf(
    await tx.delete(clientReports).where(eq(clientReports.clientId, clientId)).returning({ id: clientReports.id }),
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
            'Klien ini masih punya proyek, honor KOL, retainer, invoice, atau dana titipan yang belum selesai. Selesaikan dulu, lalu coba lagi.',
          );
        }
      }
      const recordIds: string[] = [];
      for (const step of ANONYMIZE_STEPS) recordIds.push(...(await step(tx, clientId)));
      await clearInputHashes(tx, recordIds);
      await writeAudit(tx, { actor, action: 'client.anonymize', entityType: 'client', entityId: clientId });
      return { entityId: clientId };
    },
    load: async (_tx, clientId) => ({ clientId }),
  });
}
