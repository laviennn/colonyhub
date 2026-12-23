import { and, asc, desc, eq, isNotNull, isNull, ne, sql, type SQL } from 'drizzle-orm';
import {
  allocateProRata,
  CLOSED_PROJECT_STATUSES,
  invoiceTotals,
  lineAmount,
  periodRange,
  proposalTotals,
  settlementState,
  todayJakarta,
  type BusinessProfile,
  type InvoiceBillingSnapshot,
  type InvoiceDraftInput,
  type InvoiceKind,
  type InvoiceLineInput,
  type InvoiceState,
  type IsoDate,
  type IssueInput,
  type LeadSource,
  type Model,
  type Period,
  type ProposalDraft,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  conflict,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  storedId,
  type ClientRecord,
} from './client-lock';
import {
  exactNumber,
  findLinks,
  freeMilestones,
  lockInvoice,
  openAmount,
  refusal,
  rupiah,
  settledAmount,
  type LockedInvoice,
} from './finance-shared';
import { setClientStage } from './leads';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { nextDocumentNumber } from './profile';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationFailure, type MutationResult } from './runtime';
import {
  businessProfile,
  clientProjects,
  clients,
  invoiceLines,
  invoices,
  leads,
  paymentAllocations,
  payments,
  projectMilestones,
  proposalVersions,
} from './schema';

/* Invoices hold amounts only, so every route and page that gives one away needs `finance:view`. */

type InvoiceRow = typeof invoices.$inferSelect;
export type InvoiceLineRecord = typeof invoiceLines.$inferSelect;
export type InvoiceRecord = InvoiceRow & {
  lines: InvoiceLineRecord[];
  /** From valid payments. */
  cashPaid: number;
  withheld: number;
  /** 0 unless it is issued. */
  remaining: number;
  state: InvoiceState;
};
/** `periksa_baris`: there was no proposal to split the amount by, so someone has to check unit and kind. */
export type MilestoneInvoice = InvoiceRecord & { warning: 'periksa_baris' | null };
export type InvoiceDetail = {
  invoice: InvoiceRecord;
  clientName: string;
  projectName: string | null;
  payments: (typeof payments.$inferSelect)[];
};

/* ---------------------------------------------------------------- reading */

export async function findInvoice(tx: Pick<BusinessTx, 'select'>, id: string): Promise<InvoiceRecord | null> {
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id));
  if (!invoice) return null;
  const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, id)).orderBy(asc(invoiceLines.sort));
  const [paid] = await tx
    .select({
      cash: rupiah(sql`coalesce(sum(${payments.cashAmount}), 0)`),
      withheld: rupiah(sql`coalesce(sum(${payments.withheldAmount}), 0)`),
    })
    .from(payments)
    .where(and(eq(payments.invoiceId, id), eq(payments.status, 'sah')));
  const { cash, withheld } = paid!;
  const { status, total, writtenOffAmount: writtenOff, dueOn } = invoice;
  const isIssued = status === 'terbit';
  return {
    ...invoice,
    lines,
    cashPaid: cash,
    withheld,
    remaining: isIssued ? total - cash - withheld - writtenOff : 0,
    state: isIssued ? settlementState({ total, settled: cash + withheld, writtenOff, dueOn: dueOn!, today: todayJakarta() }) : status,
  };
}

export async function getInvoice(id: string): Promise<InvoiceDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const invoice = await findInvoice(db, id);
  if (!invoice) return null;
  const [[names], itsPayments] = await Promise.all([
    db
      .select({ clientName: clients.name, projectName: clientProjects.name })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .leftJoin(clientProjects, eq(clientProjects.id, invoices.projectId))
      .where(eq(invoices.id, id)),
    db.select().from(payments).where(eq(payments.invoiceId, id)).orderBy(desc(payments.receivedOn), desc(payments.createdAt)),
  ]);
  return { invoice, ...names!, payments: itsPayments };
}

export type InvoiceListItem = Pick<
  InvoiceRow,
  'id' | 'number' | 'clientId' | 'projectId' | 'retainerPeriod' | 'kind' | 'status' | 'issueOn' | 'dueOn' | 'total' | 'revision'
> & {
  clientName: string;
  projectName: string | null;
  state: InvoiceState;
  remaining: number;
  /** The part of the figure that was asked for with `paidIn` or `openAt`. The items add up to it. */
  counted: number | null;
};

export type InvoiceFilter = {
  clientId?: string;
  projectId?: string;
  state?: InvoiceState;
  /** Issued in that month. */
  period?: Period;
  /** What makes up the income of that month, also of one row of its breakdown. */
  paidIn?: Period;
  /** What was open at the end of that day. */
  openAt?: IsoDate;
  unit?: UnitSlug;
  /** `tanpa-model` is a row of the breakdown too. */
  model?: Model | 'tanpa-model';
  source?: LeadSource;
};

export async function listInvoices(
  filter: InvoiceFilter = {},
  { today = todayJakarta() }: { today?: IsoDate } = {},
): Promise<LimitedList<InvoiceListItem>> {
  const { clientId, projectId, state, period, paidIn, openAt, unit, model, source } = filter;
  if (!isUsableFilter({ ids: [clientId, projectId], dates: [openAt] })) return limitedList<InvoiceListItem>([]);
  // The same rules as `settlementState`.
  const stateNow = sql<InvoiceState>`(case
    when ${invoices.status} <> 'terbit' then ${invoices.status}
    when ${openAmount()} <= 0 then case when ${invoices.writtenOffAmount} > 0 then 'ditutup' else 'lunas' end
    when ${invoices.dueOn} < ${today}::date then 'terlambat'
    when ${settledAmount()} > 0 then 'sebagian'
    else 'belum_dibayar' end)`;
  const lineOfUnit = unit ? sql`and ${invoiceLines.unit} = ${unit}` : sql``;
  let counted: SQL | null = null;
  if (paidIn) {
    const { start, end } = periodRange(paidIn);
    counted = sql`(
      select coalesce(sum(${paymentAllocations.cashAmount}), 0) from ${paymentAllocations}
      join ${payments} on ${payments.id} = ${paymentAllocations.paymentId}
      join ${invoiceLines} on ${invoiceLines.id} = ${paymentAllocations.invoiceLineId}
      where ${payments.invoiceId} = ${invoices.id} and ${payments.status} = 'sah' and ${invoiceLines.kind} = 'jasa'
        and ${payments.receivedOn} between ${start}::date and ${end}::date ${lineOfUnit}
    )`;
  } else if (openAt) {
    counted = openAmount(openAt);
  }
  const issued = period && periodRange(period);
  const rows = await getBusinessDb()
    .select({
      id: invoices.id,
      number: invoices.number,
      clientId: invoices.clientId,
      projectId: invoices.projectId,
      retainerPeriod: invoices.retainerPeriod,
      kind: invoices.kind,
      status: invoices.status,
      issueOn: invoices.issueOn,
      dueOn: invoices.dueOn,
      total: invoices.total,
      revision: invoices.revision,
      clientName: clients.name,
      projectName: clientProjects.name,
      state: stateNow,
      remaining: rupiah(openAmount()),
      counted: sql<number | null>`${counted ?? sql`null::bigint`}`.mapWith((value) => (value === null ? null : exactNumber(value))),
    })
    .from(invoices)
    .innerJoin(clients, eq(clients.id, invoices.clientId))
    .leftJoin(clientProjects, eq(clientProjects.id, invoices.projectId))
    .leftJoin(leads, eq(leads.id, invoices.leadId))
    .where(
      and(
        clientId ? eq(invoices.clientId, clientId) : undefined,
        projectId ? eq(invoices.projectId, projectId) : undefined,
        state ? sql`${stateNow} = ${state}` : undefined,
        issued ? sql`${invoices.issueOn} between ${issued.start}::date and ${issued.end}::date` : undefined,
        issued && !state ? ne(invoices.status, 'draft') : undefined,
        counted ? sql`${counted} > 0` : undefined,
        unit
          ? sql`exists (select 1 from ${invoiceLines} where ${invoiceLines.invoiceId} = ${invoices.id} ${lineOfUnit})`
          : undefined,
        model ? (model === 'tanpa-model' ? isNull(invoices.model) : eq(invoices.model, model)) : undefined,
        source ? sql`coalesce(${leads.source}, ${clients.firstSource}) = ${source}` : undefined,
      ),
    )
    .orderBy(sql`${invoices.issueOn} desc nulls first`, desc(invoices.createdAt), asc(invoices.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows);
}

/* ----------------------------------------------------------------- drafts */

const totalsOf = (lines: readonly InvoiceLineInput[]) => {
  const { service, passthrough, total } = invoiceTotals(lines);
  return { serviceTotal: service, passthroughTotal: passthrough, total };
};

async function insertLines(tx: BusinessTx, invoiceId: string, lines: readonly InvoiceLineInput[]): Promise<void> {
  if (lines.length === 0) return;
  await tx.insert(invoiceLines).values(
    lines.map(({ kind, unit, description, quantity, unitPrice, discount }, sort) => ({
      invoiceId,
      sort,
      kind,
      unit,
      description,
      quantity,
      unitPrice,
      discount,
      amount: lineAmount({ quantity, unitPrice, discount }),
    })),
  );
}

/** Stores a new draft. The caller holds the client, and has checked what the draft points to. */
export async function insertInvoiceDraft(
  tx: BusinessTx,
  values: Omit<typeof invoices.$inferInsert, 'serviceTotal' | 'passthroughTotal' | 'total' | 'status' | 'number'>,
  lines: readonly InvoiceLineInput[],
  actor: Actor,
): Promise<string> {
  const [created] = await tx.insert(invoices).values({ ...values, ...totalsOf(lines) }).returning({ id: invoices.id });
  const id = created!.id;
  await insertLines(tx, id, lines);
  await writeAudit(tx, { actor, action: 'invoice.create', entityType: 'invoice', entityId: id });
  return id;
}

/** Without `id` this makes a draft. With `id` the lines are replaced, and other missing fields stay. */
export async function saveInvoiceDraft(
  input: InvoiceDraftInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<InvoiceRecord>> {
  const { id, expectedRevision, lines, model, locale, notes } = input;
  const clientId = storedId(input.clientId);
  const projectId = storedId(input.projectId);
  const leadId = storedId(input.leadId);
  return runMutation({
    actor,
    operationId,
    kind: 'invoice.save',
    input,
    run: async (tx) => {
      if (id === undefined) {
        const client = await lockEditableClient(tx, clientId);
        if ('ok' in client) return client;
        const links = await findLinks(tx, client.id, { projectId, leadId });
        if ('ok' in links) return links;
        const { project } = links;
        const values = {
          clientId: client.id,
          projectId,
          leadId: leadId === undefined ? project?.leadId : leadId,
          model: model === undefined ? project?.model : model,
          locale: locale ?? client.locale,
          notes,
        };
        return { entityId: await insertInvoiceDraft(tx, values, lines, actor) };
      }
      const locked = await lockInvoice(tx, id);
      if ('ok' in locked) return locked;
      const { invoice } = locked;
      if (invoice.status !== 'draft') return refusal('invoice_locked');
      if (invoice.revision !== expectedRevision) return conflict(invoice.revision);
      if (clientId !== invoice.clientId) return refusal('client_fixed', 'clientId');
      const links = await findLinks(tx, invoice.clientId, { projectId, leadId });
      if ('ok' in links) return links;
      const hasSource = invoice.sourceMilestoneId !== null || invoice.retainerId !== null;
      if (hasSource && changedFields(invoice, { projectId, leadId }).length > 0) return refusal('source_fixed');
      const values = { projectId, leadId, model, locale, notes };
      const before = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id)).orderBy(asc(invoiceLines.sort));
      await tx.delete(invoiceLines).where(eq(invoiceLines.invoiceId, invoice.id));
      await insertLines(tx, invoice.id, lines);
      await tx
        .update(invoices)
        .set({ ...values, ...totalsOf(lines), revision: invoice.revision + 1, updatedAt: new Date() })
        .where(eq(invoices.id, invoice.id));
      const asSent = before.map(({ kind, unit, description, quantity, unitPrice, discount }) => ({
        kind,
        unit,
        description,
        quantity,
        unitPrice,
        discount,
      }));
      const fields = changedFields({ ...invoice, lines: asSent }, { ...values, lines });
      await writeAudit(tx, { actor, action: 'invoice.update', entityType: 'invoice', entityId: invoice.id, fields });
      return { entityId: invoice.id };
    },
    load: findInvoice,
  });
}

/* ------------------------------------------------------------- milestones */

type MilestoneRow = typeof projectMilestones.$inferSelect;
type ProjectRow = typeof clientProjects.$inferSelect;

async function findMilestone(tx: Pick<BusinessTx, 'select'>, id: string): Promise<{ milestone: MilestoneRow; project: ProjectRow } | null> {
  const [found] = await tx
    .select({ milestone: projectMilestones, project: clientProjects })
    .from(projectMilestones)
    .innerJoin(clientProjects, eq(clientProjects.id, projectMilestones.projectId))
    .where(eq(projectMilestones.id, id));
  return found ?? null;
}

/**
 * The amount of a milestone over the one-time lines of the approved proposal, in proportion, so that
 * income per unit is right and the ad budget of the client stays apart. Without a proposal, or with more
 * than it was about, it is one line for someone to check.
 */
function milestoneLines(
  { title, amount }: MilestoneRow,
  { units }: ProjectRow,
  content: ProposalDraft | null,
): { lines: InvoiceLineInput[]; warning: MilestoneInvoice['warning'] } {
  const line = { quantity: 1, discount: 0 };
  if (!content || amount! > proposalTotals(content).once) {
    return { lines: [{ ...line, kind: 'jasa', unit: units[0] ?? null, description: title, unitPrice: amount! }], warning: 'periksa_baris' };
  }
  const priced = content.lines.filter(({ billing }) => billing === 'sekali');
  const parts = allocateProRata(priced.map((row) => row.amount), amount!);
  const lines = priced.flatMap(({ kind, unit, description }, index) => {
    const unitPrice = parts[index]!;
    return unitPrice === 0 ? [] : [{ ...line, kind, unit, description: `${description} (${title})`, unitPrice }];
  });
  return { lines, warning: null };
}

async function approvedContent(tx: Pick<BusinessTx, 'select'>, { proposalVersionId }: ProjectRow): Promise<ProposalDraft | null> {
  if (!proposalVersionId) return null;
  const [version] = await tx
    .select({ content: proposalVersions.contentJson })
    .from(proposalVersions)
    .where(eq(proposalVersions.id, proposalVersionId));
  return version?.content ?? null;
}

async function milestoneInvoiceKind(tx: BusinessTx, { id, projectId, billWhen }: MilestoneRow): Promise<InvoiceKind> {
  if (billWhen === 'tanggal') {
    const [earlier] = await tx
      .select({ id: invoices.id })
      .from(invoices)
      .where(and(eq(invoices.projectId, projectId), ne(invoices.status, 'batal')))
      .limit(1);
    if (!earlier) return 'dp';
  }
  const [unbilled] = await tx
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(
      and(
        eq(projectMilestones.projectId, projectId),
        ne(projectMilestones.id, id),
        isNotNull(projectMilestones.amount),
        isNull(projectMilestones.invoiceId),
      ),
    )
    .limit(1);
  return unbilled ? 'termin' : 'pelunasan';
}

/** Also before the milestone is ready, but in a project that is over only what was finished. */
export async function createInvoiceFromMilestone(
  milestoneId: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<MilestoneInvoice>> {
  return runMutation<MilestoneInvoice>({
    actor,
    operationId,
    kind: 'invoice.from_milestone',
    input: { milestoneId },
    run: async (tx) => {
      const found = isUuid(milestoneId) ? await findMilestone(tx, milestoneId) : null;
      if (!found) return NOT_FOUND;
      const client = await lockEditableClient(tx, found.project.clientId);
      if ('ok' in client) return client;
      const [project] = await tx.select().from(clientProjects).where(eq(clientProjects.id, found.project.id)).for('no key update');
      const [milestone] = await tx.select().from(projectMilestones).where(eq(projectMilestones.id, milestoneId)).for('no key update');
      if (!project || !milestone) return NOT_FOUND;
      if (milestone.invoiceId !== null) return refusal('already_billed');
      if (!milestone.amount) return refusal('milestone_without_amount');
      const isOver = (CLOSED_PROJECT_STATUSES as readonly string[]).includes(project.status);
      if (isOver && milestone.billWhen === 'selesai' && milestone.status !== 'selesai') return refusal('milestone_unfinished');
      const { lines } = milestoneLines(milestone, project, await approvedContent(tx, project));
      const { id: projectId, leadId, model } = project;
      const kind = await milestoneInvoiceKind(tx, milestone);
      const values = { clientId: client.id, projectId, leadId, model, locale: client.locale, kind, sourceMilestoneId: milestone.id };
      const entityId = await insertInvoiceDraft(tx, values, lines, actor);
      await tx
        .update(projectMilestones)
        .set({ invoiceId: entityId, updatedAt: new Date() })
        .where(eq(projectMilestones.id, milestone.id));
      return { entityId };
    },
    load: async (tx, id) => {
      const invoice = await findInvoice(tx, id);
      const source = await findMilestone(tx, milestoneId);
      if (!invoice) return null;
      const warning = source?.milestone.amount
        ? milestoneLines(source.milestone, source.project, await approvedContent(tx, source.project)).warning
        : null;
      return { ...invoice, warning };
    },
  });
}

/* ------------------------------------------------- issuing and cancelling */

function billingSnapshot(
  profile: Omit<BusinessProfile, 'revision'>,
  client: ClientRecord,
  locale: InvoiceRow['locale'],
  projectName: string | null,
): InvoiceBillingSnapshot {
  const { legalName, address, email, phone, taxId, bankAccounts, documentFooter } = profile;
  return {
    issuer: { legalName, address, email, phone, taxId },
    bankAccounts,
    footer: documentFooter[locale],
    client: { name: client.billingName ?? client.name, address: client.billingAddress, taxId: client.taxId },
    projectName,
  };
}

/** Gives the number and fixes what is on the paper. From then on nothing of it changes. */
export async function issueInvoice(
  id: string,
  input: IssueInput,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<InvoiceRecord>> {
  const { issueOn, dueOn } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'invoice.issue',
    input: { id, issueOn, dueOn, expectedRevision },
    run: async (tx) => {
      const locked = await lockInvoice(tx, id);
      if ('ok' in locked) return locked;
      const { client, invoice } = locked;
      if (invoice.status !== 'draft') return refusal('invoice_locked');
      if (invoice.revision !== expectedRevision) return conflict(invoice.revision);
      if (dueOn < issueOn) return refusal('due_before_issue', 'dueOn');
      if (invoice.total === 0) return refusal('total_zero');
      const [profile] = await tx.select().from(businessProfile).where(eq(businessProfile.id, 1)).for('share');
      if (!profile || profile.bankAccounts.length === 0) return refusal('profile_incomplete');
      const links = await findLinks(tx, client.id, { projectId: invoice.projectId });
      if ('ok' in links) return links;
      const snapshot = billingSnapshot(profile, client, invoice.locale, links.project?.name ?? null);
      await recordClientActivity(tx, client.id, todayJakarta());
      // Someone who is billed is a client. An archived one stays in the archive.
      if (client.stage === 'prospek') await setClientStage(tx, client, 'klien', actor);
      await writeAudit(tx, { actor, action: 'invoice.issue', entityType: 'invoice', entityId: invoice.id, fields: ['status'] });
      // Last, because everyone who issues an invoice waits for this number until the transaction ends.
      const number = await nextDocumentNumber(tx, 'INV', Number(issueOn.slice(0, 4)));
      const now = new Date();
      await tx
        .update(invoices)
        .set({
          number,
          status: 'terbit',
          issueOn,
          dueOn,
          billingSnapshot: snapshot,
          issuedAt: now,
          revision: invoice.revision + 1,
          updatedAt: now,
        })
        .where(eq(invoices.id, invoice.id));
      return { entityId: invoice.id };
    },
    load: findInvoice,
  });
}

/** Cancels an invoice that the caller holds, and frees what it billed. */
export async function cancelLockedInvoice(
  tx: BusinessTx,
  { invoice, milestoneIds }: Pick<LockedInvoice, 'invoice' | 'milestoneIds'>,
  reason: string,
  actor: Actor,
): Promise<void> {
  await freeMilestones(tx, milestoneIds);
  await tx
    .update(invoices)
    .set({ status: 'batal', voidReason: reason, revision: invoice.revision + 1, updatedAt: new Date() })
    .where(eq(invoices.id, invoice.id));
  await writeAudit(tx, { actor, action: 'invoice.void', entityType: 'invoice', entityId: invoice.id, fields: ['status'] });
}

/** Also for a draft. The number of an issued one is never used again. */
export async function voidInvoice(
  id: string,
  reason: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<InvoiceRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'invoice.void',
    input: { id, reason, expectedRevision },
    run: async (tx) => {
      const locked = await lockInvoice(tx, id);
      if ('ok' in locked) return locked;
      const { invoice } = locked;
      if (invoice.status === 'batal') return refusal('invoice_void');
      if (invoice.revision !== expectedRevision) return conflict(invoice.revision);
      if (!reason.trim()) return refusal('reason_required', 'reason');
      const [paid] = await tx
        .select({ id: payments.id })
        .from(payments)
        .where(and(eq(payments.invoiceId, invoice.id), eq(payments.status, 'sah')))
        .limit(1);
      if (paid) return refusal('has_payments');
      await cancelLockedInvoice(tx, locked, reason.trim(), actor);
      return { entityId: invoice.id };
    },
    load: findInvoice,
  });
}

/**
 * A new draft with the content of a cancelled invoice. It bills the same milestone or month, unless
 * another invoice does by now.
 */
export async function duplicateInvoice(id: string, actor: Actor, operationId: string): Promise<MutationResult<InvoiceRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'invoice.duplicate',
    input: { id },
    run: async (tx): Promise<{ entityId: string } | MutationFailure> => {
      const [source] = isUuid(id) ? await tx.select().from(invoices).where(eq(invoices.id, id)) : [];
      if (!source) return NOT_FOUND;
      const client = await lockEditableClient(tx, source.clientId);
      if ('ok' in client) return client;
      // The milestone can be gone, when it was added by hand and removed after the cancellation.
      const [milestone] = source.sourceMilestoneId
        ? await tx.select().from(projectMilestones).where(eq(projectMilestones.id, source.sourceMilestoneId)).for('no key update')
        : [];
      const [original] = await tx.select().from(invoices).where(eq(invoices.id, source.id)).for('update');
      if (original!.status !== 'batal') return refusal('invoice_not_void');
      const { clientId, projectId, leadId, retainerId, retainerPeriod, kind, model, locale, notes, issueOn, dueOn } = original!;
      if (milestone && milestone.invoiceId !== null) return refusal('already_billed');
      if (retainerId && retainerPeriod) {
        const [other] = await tx
          .select({ id: invoices.id })
          .from(invoices)
          .where(
            and(eq(invoices.retainerId, retainerId), eq(invoices.retainerPeriod, retainerPeriod), ne(invoices.status, 'batal')),
          );
        if (other) return refusal('already_billed');
      }
      const lines = await tx.select().from(invoiceLines).where(eq(invoiceLines.invoiceId, source.id)).orderBy(asc(invoiceLines.sort));
      const entityId = await insertInvoiceDraft(
        tx,
        {
          ...{ clientId, projectId, leadId, retainerId, retainerPeriod, kind, model, locale, notes },
          sourceMilestoneId: milestone?.id,
          // Only the days between them count: issuing it asks for the dates.
          issueOn,
          dueOn,
        },
        lines,
        actor,
      );
      if (milestone) {
        await tx
          .update(projectMilestones)
          .set({ invoiceId: entityId, updatedAt: new Date() })
          .where(eq(projectMilestones.id, milestone.id));
      }
      return { entityId };
    },
    load: findInvoice,
  });
}
