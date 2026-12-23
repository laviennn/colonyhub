import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { randomUuid, type ProposalDraft } from '@colonyhub/content/business';
import {
  clientProjects,
  completeMilestone,
  createInvoiceFromMilestone,
  createProject,
  duplicateInvoice,
  getBreakdown,
  getInvoice,
  getPostgresDb,
  invoices,
  issueInvoice,
  listInvoices,
  projectDeliverables,
  projectMilestones,
  reopenMilestone,
  saveClient,
  saveInvoiceDraft,
  saveMilestone,
  voidInvoice,
  type InvoiceRecord,
  type ProjectRecord,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { line, PROFILE, setToday, useFinanceDatabase } from './finance-fixture-f1';
import { closeAnyway, decide, readyDraft, stored, useProposalDatabase } from './proposal-fixtures';

describe.skipIf(!databaseUrl)('invoices', () => {
  const base = useFinanceDatabase(useProposalDatabase());
  const { state, addClient, addSent, saveProfile, draft, issue, pay } = base;
  beforeEach(() => setToday('2027-03-05'));
  afterEach(() => {
    vi.useRealTimers();
  });

  const cancel = (invoice: InvoiceRecord, reason = 'Salah tagih') =>
    voidInvoice(invoice.id, reason, invoice.revision, state.actor, op());
  const bill = (milestoneId: string) => createInvoiceFromMilestone(milestoneId, state.actor, op());
  const milestonesOf = (projectId: string) =>
    getPostgresDb().select().from(projectMilestones).where(eq(projectMilestones.projectId, projectId)).orderBy(projectMilestones.sort);
  const priced = (unit: 'creative' | 'web-development', amount: number, kind: 'jasa' | 'titipan' = 'jasa') =>
    ({ id: randomUuid(), unit, kind, billing: 'sekali', description: `Harga ${unit}`, amount }) as const;

  async function approve(overrides: Partial<ProposalDraft> = {}): Promise<ProjectRecord> {
    const sent = await addSent({ draft: readyDraft(overrides), validUntil: '2099-01-01' });
    expect(await decide(sent.rawToken, 'setuju')).toEqual(stored());
    const [project] = await getPostgresDb().select().from(clientProjects).where(eq(clientProjects.clientId, sent.lead.clientId));
    return project!;
  }

  it('gets its number, and the paper that never changes, only when it is issued', async () => {
    await saveProfile();
    const client = await addClient({ billingName: 'PT Contoh Satu Tbk', billingAddress: 'Jl. Klien 9', taxId: '01.234' });
    const made = await draft(client.id, [line(1_500_000, { quantity: 2, discount: 500_000 }), line(1_000_000, { kind: 'titipan', unit: null })]);
    expect(made).toMatchObject({ number: null, state: 'draft', serviceTotal: 2_500_000, passthroughTotal: 1_000_000, total: 3_500_000 });
    const issued = await done(issue(made, '2027-03-05', '2027-03-19'));
    expect(issued).toMatchObject({ number: 'INV-2027-0001', status: 'terbit', state: 'belum_dibayar', remaining: 3_500_000 });
    const paper = {
      issuer: { legalName: PROFILE.legalName },
      bankAccounts: PROFILE.bankAccounts,
      footer: 'Terima kasih',
      client: { name: 'PT Contoh Satu Tbk', address: 'Jl. Klien 9', taxId: '01.234' },
    };
    expect(issued.billingSnapshot).toMatchObject(paper);
    const [{ revision }] = await state.sql`SELECT revision FROM clients WHERE id = ${client.id}` as unknown as [{ revision: number }];
    await done(
      saveClient(
        { id: client.id, expectedRevision: revision, name: 'Nama Baru', kind: 'perusahaan', firstSource: 'iklan', billingName: 'Lain' },
        state.actor,
        op(),
      ),
    );
    expect((await getInvoice(issued.id))!.invoice.billingSnapshot).toMatchObject(paper);
    const change = { id: issued.id, expectedRevision: issued.revision, clientId: client.id, lines: [line(1)] };
    expect(await saveInvoiceDraft(change, state.actor, op())).toEqual(refused('invoice_locked'));
    // The year is the one on the paper.
    expect(await done(issue(await draft(client.id, [line(1)]), '2026-12-31', '2027-01-14'))).toMatchObject({ number: 'INV-2026-0001' });
  });

  it('gives one number to a draft that two people issue at once', async () => {
    await saveProfile();
    const client = await addClient();
    const made = await draft(client.id, [line(1_000)]);
    const results = await base.overlap(
      client.id,
      () => issue(made, '2027-03-05', '2027-03-19'),
      () => issue(made, '2027-03-05', '2027-03-19'),
    );
    expect(results).toEqual([expect.objectContaining({ ok: true }), refused('invoice_locked')]);
    expect(await done(issue(await draft(client.id, [line(1_000)]), '2027-03-05', '2027-03-19'))).toMatchObject({ number: 'INV-2027-0002' });
  });

  it('is not issued without a bank account, an amount or possible dates', async () => {
    const client = await addClient();
    const made = await draft(client.id, [line(1_000)]);
    expect(await issue(made, '2027-03-05', '2027-03-19')).toEqual(refused('profile_incomplete'));
    await saveProfile();
    await state.sql`UPDATE business_profile SET bank_accounts = '[]'`;
    expect(await issue(made, '2027-03-05', '2027-03-19')).toEqual(refused('profile_incomplete'));
    expect(await issue(made, '2027-03-05', '2027-03-04')).toEqual(refused('due_before_issue'));
    expect(await issue(await draft(client.id, []), '2027-03-05', '2027-03-19')).toEqual(refused('total_zero'));
  });

  it('is cancelled with a reason, not while it has payments, and never gives its number away', async () => {
    await saveProfile();
    const client = await addClient();
    const issued = await done(issue(await draft(client.id, [line(1_000)]), '2027-03-05', '2027-03-19'));
    await done(pay(issued.id, '2027-03-05', 400));
    const { invoice } = (await getInvoice(issued.id))!;
    expect(invoice.state).toBe('sebagian');
    expect(await cancel(invoice)).toEqual(refused('has_payments'));
    const other = await draft(client.id, [line(1_000)]);
    expect(await cancel(other, ' ')).toEqual(refused('reason_required'));
    expect(await done(cancel(await done(issue(other, '2027-03-05', '2027-03-19'))))).toMatchObject({ state: 'batal', number: 'INV-2027-0002' });
    expect(await done(issue(await draft(client.id, [line(1)]), '2027-03-05', '2027-03-19'))).toMatchObject({ number: 'INV-2027-0003' });
    expect((await listInvoices({ state: 'batal' })).items.map(({ number }) => number)).toEqual(['INV-2027-0002']);
    expect((await listInvoices({ state: 'sebagian', clientId: client.id })).items).toMatchObject([{ remaining: 600, total: 1_000 }]);
  });

  it('refuses a project or a lead of someone else', async () => {
    const [mine, other] = [await addClient(), await addClient({ name: 'PT Contoh Dua' })];
    const project = await done(
      createProject({ clientId: other.id, name: 'Lain', model: 'seed', units: ['creative'], startOn: '2027-03-01' }, state.actor, op()),
    );
    const attempt = saveInvoiceDraft({ clientId: mine.id, projectId: project.id, lines: [] }, state.actor, op());
    expect(await attempt).toEqual(refused('project_not_found'));
  });

  describe('from a milestone', () => {
    it('splits the amount over the prices of the proposal and keeps the ad budget apart', async () => {
      const project = await approve({
        units: ['strategy', 'creative', 'web-development'],
        lines: [priced('creative', 6_000_000), priced('web-development', 4_000_000)],
      });
      const [first, second] = await milestonesOf(project.id);
      const made = await done(bill(first!.id));
      expect(made).toMatchObject({ kind: 'dp', total: 5_000_000, warning: null, projectId: project.id, leadId: project.leadId, model: 'seed' });
      expect(made.lines.map(({ unit, amount }) => [unit, amount])).toEqual([
        ['creative', 3_000_000],
        ['web-development', 2_000_000],
      ]);
      expect(await done(bill(second!.id))).toMatchObject({ kind: 'pelunasan' });
    });

    it('bills and earns without any unit when the proposal had only headings of its own', async () => {
      const id = randomUuid();
      const project = await approve({
        units: [],
        headings: [{ id, title: 'Pendampingan acara', unit: null }],
        scope: [{ id: randomUuid(), headingId: id, text: 'Rapat mingguan' }],
        lines: [{ ...priced('creative', 10_000_000), unit: null }],
      });
      expect(project.units).toEqual([]);
      const work = await getPostgresDb().select().from(projectDeliverables).where(eq(projectDeliverables.projectId, project.id));
      expect(work).toMatchObject([{ title: 'Rapat mingguan', unit: null }]);
      const [first] = await milestonesOf(project.id);
      const made = await done(bill(first!.id));
      expect(made.lines).toMatchObject([{ kind: 'jasa', unit: null, amount: 5_000_000 }]);
      await saveProfile();
      const issued = await done(issue(made, '2027-03-05', '2027-03-19'));
      await done(pay(issued.id, '2027-03-05', 5_000_000));
      expect(await getBreakdown('2027-03', 'unit')).toMatchObject([{ key: 'tanpa-unit', amount: 5_000_000 }]);
    });

    it('keeps client money as such, to the last Rupiah', async () => {
      const project = await approve({
        units: ['strategy', 'creative', 'web-development'],
        lines: [priced('creative', 6_666_667), priced('web-development', 3_333_333, 'titipan')],
      });
      const [first] = await milestonesOf(project.id);
      const made = await done(bill(first!.id));
      expect(made.lines.map(({ kind, amount }) => [kind, amount])).toEqual([
        ['jasa', 3_333_334],
        ['titipan', 1_666_666],
      ]);
      expect(made.total).toBe(5_000_000);
    });

    it('is one line to check without a proposal, or with more than it was about', async () => {
      const client = await addClient();
      const byHand = await done(
        createProject({ clientId: client.id, name: 'Lain', model: 'seed', units: ['social'], startOn: '2027-03-01' }, state.actor, op()),
      );
      const approved = await approve();
      for (const [project, amount] of [[byHand, 700], [approved, 10_000_001]] as const) {
        const step = await done(
          saveMilestone({ projectId: project.id, title: 'Tambahan', amount }, { canSeeMoney: true }, state.actor, op()),
        );
        const made = await done(bill(step.id));
        expect(made).toMatchObject({ warning: 'periksa_baris', total: amount, lines: [{ kind: 'jasa', unit: project.units[0], amount }] });
      }
      const empty = await done(saveMilestone({ projectId: byHand.id, title: 'Tanpa nominal' }, { canSeeMoney: true }, state.actor, op()));
      expect(await bill(empty.id)).toEqual(refused('milestone_without_amount'));
    });

    it('is billed once, also by two people at once, and again after a cancellation', async () => {
      const project = await approve();
      const [first] = await milestonesOf(project.id);
      const results = await base.overlap(project.clientId, () => bill(first!.id), () => bill(first!.id));
      expect(results).toEqual([expect.objectContaining({ ok: true }), refused('already_billed')]);
      const made = await done(Promise.resolve(results[0]));
      await done(cancel(made));
      expect((await milestonesOf(project.id))[0]!.invoiceId).toBeNull();

      const copy = await done(duplicateInvoice(made.id, state.actor, op()));
      expect(copy).toMatchObject({ status: 'draft', number: null, total: made.total, kind: 'dp', sourceMilestoneId: first!.id });
      expect((await milestonesOf(project.id))[0]!.invoiceId).toBe(copy.id);
      expect(await duplicateInvoice(made.id, state.actor, op())).toEqual(refused('already_billed'));
      expect(await duplicateInvoice(copy.id, state.actor, op())).toEqual(refused('invoice_not_void'));
      const [count] = await state.sql`SELECT count(*)::int AS n FROM invoices WHERE status <> 'batal'`;
      expect(count!.n).toBe(1);
    });

    it('locks what it bills, and is still possible for finished work of a closed project', async () => {
      const project = await approve();
      const [first, second] = await milestonesOf(project.id);
      const target = { projectId: project.id, id: second!.id };
      await done(completeMilestone({ ...target, expectedRevision: 1 }, state.actor, op()));
      await done(closeAnyway(project.id, project.revision, state.actor));
      const made = await done(bill(second!.id));
      expect(await reopenMilestone({ ...target, expectedRevision: 2 }, state.actor, op())).toEqual(refused('project_closed'));
      await state.sql`UPDATE client_projects SET status = 'berjalan', closed_on = NULL`;
      expect(await reopenMilestone({ ...target, expectedRevision: 2 }, state.actor, op())).toEqual(refused('milestone_billed'));
      expect(await bill(second!.id)).toEqual(refused('already_billed'));
      await done(cancel(made));
      await done(reopenMilestone({ ...target, expectedRevision: 2 }, state.actor, op()));
      await state.sql`UPDATE client_projects SET status = 'batal', cancel_reason = 'x', closed_on = '2027-03-05'`;
      expect(await bill(second!.id)).toEqual(refused('milestone_unfinished'));
      expect(await done(bill(first!.id))).toMatchObject({ kind: 'dp' });
    });
  });

  it('leaves nothing half done when the last step fails', async () => {
    await saveProfile();
    const client = await addClient();
    const made = await draft(client.id, [line(1_000)]);
    expect(await issueInvoice(made.id, { issueOn: '2027-03-05', dueOn: '2027-03-19' }, 9, state.actor, op())).toEqual({
      ok: false,
      reason: 'conflict',
      currentRevision: 1,
    });
    expect(await getPostgresDb().select().from(invoices)).toMatchObject([{ status: 'draft', number: null }]);
    expect(await state.sql`SELECT 1 FROM document_counters WHERE kind = 'INV'`).toHaveLength(0);
  });
});
