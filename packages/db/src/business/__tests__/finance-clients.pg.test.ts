import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  anonymizeClient,
  createInvoiceFromMilestone,
  createProject,
  closeProject,
  getInvoice,
  getPostgresDb,
  invoices,
  listClients,
  payments,
  projectMilestones,
  retainers,
  saveExpense,
  saveMilestone,
  saveRetainer,
  setRetainerStatus,
  storedFiles,
  registerFile,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';
import { line, setToday, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-03-05';

describe.skipIf(!databaseUrl)('clients with invoices', () => {
  const { state, addClient, saveProfile, draft, issue, pay, spend } = useFinanceDatabase(useClientDatabase());
  beforeEach(async () => {
    setToday(TODAY);
    await saveProfile();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const anonymize = (clientId: string, options = {}) => anonymizeClient(clientId, state.actor, op(), options);

  it('makes a prospect that is billed a client, who is never listed as an inactive prospect', async () => {
    const client = await addClient();
    await done(issue(await draft(client.id, [line(1_000)]), TODAY, TODAY));
    const stage = async () => (await state.sql`SELECT stage FROM clients WHERE id = ${client.id}`)[0]!.stage;
    expect(await stage()).toBe('klien');
    await state.sql`UPDATE clients SET stage = 'arsip', last_activity_on = '2025-01-01', entered_as_client = false`;
    expect((await listClients({ inactiveSince: '2026-03-05' })).items).toEqual([]);
    expect(await anonymize(client.id, { inactiveSince: '2026-03-05' })).toEqual(refused('not_inactive'));
  });

  it('refuses to anonymize while money or a retainer is open', async () => {
    const client = await addClient();
    const invoice = await done(issue(await draft(client.id, [line(1_000)]), TODAY, TODAY));
    expect(await anonymize(client.id)).toEqual(refused('has_active_work'));
    await done(pay(invoice.id, TODAY, 1_000));
    const input = { clientId: client.id, name: 'Rawat', lines: [line(1)], issueDay: 5 };
    const retainer = await done(saveRetainer(input, state.actor, op()));
    await done(setRetainerStatus(retainer.id, 'aktif', retainer.revision, state.actor, op()));
    expect(await anonymize(client.id)).toEqual(refused('has_active_work'));
    await done(setRetainerStatus(retainer.id, 'selesai', 2, state.actor, op()));
    await done(anonymize(client.id));
  });

  it('refuses to anonymize while money of the client is left', async () => {
    const client = await addClient();
    const ads = line(3_000, { kind: 'titipan', unit: null });
    await done(pay((await done(issue(await draft(client.id, [ads]), TODAY, TODAY))).id, TODAY, 3_000));
    expect(await anonymize(client.id)).toEqual(refused('has_active_work'));
    await done(saveExpense({ spentOn: TODAY, categoryKey: 'iklan', description: 'Iklan', amount: 3_000, fund: 'titipan', clientId: client.id }, state.actor, op()));
    await done(anonymize(client.id));
  });

  it('keeps what was issued, paid and spent, and ends what was never issued', async () => {
    const client = await addClient();
    const proof = await done(
      registerFile(
        { operationId: op(), store: 'private', originalName: 'nota.pdf', contentType: 'application/pdf', byteSize: 1, sha256: 'x' },
        state.actor,
      ),
    );
    const issued = await done(issue(await draft(client.id, [line(1_000)]), TODAY, TODAY));
    const payment = await done(pay(issued.id, TODAY, 1_000, { reference: 'TRX 1' }));
    const expense = await spend(TODAY, 'tools', 10, { clientId: client.id, proofFileId: proof.id });
    const project = await done(
      createProject({ clientId: client.id, name: 'Web', model: 'seed', units: ['creative'], startOn: TODAY }, state.actor, op()),
    );
    const step = await done(saveMilestone({ projectId: project.id, title: 'Awal', amount: 5 }, { canSeeMoney: true }, state.actor, op()));
    const unsent = await done(createInvoiceFromMilestone(step.id, state.actor, op()));
    const waiting = await done(
      saveRetainer({ clientId: client.id, name: 'Rawat Budi', lines: [line(1)], issueDay: 5 }, state.actor, op()),
    );
    const closed = await closeProject(project.id, {}, project.revision, state.actor, op());
    if (!closed.ok) {
      const openItems = closed.reason === 'invalid' ? closed.openItems : undefined;
      await done(closeProject(project.id, { confirmOpenItems: openItems }, project.revision, state.actor, op()));
    }
    const before = await getInvoice(issued.id);

    await done(anonymize(client.id));
    const db = getPostgresDb();
    const after = await getInvoice(issued.id);
    expect(after).toEqual({ ...before, clientName: 'Klien terhapus' });
    expect(await db.select().from(payments).where(eq(payments.id, payment.id))).toMatchObject([{ reference: 'TRX 1' }]);
    expect(await db.select().from(storedFiles)).toMatchObject([{ ownerId: expense.id }]);
    expect(await db.select().from(invoices).where(eq(invoices.id, unsent.id))).toMatchObject([{ status: 'batal', number: null }]);
    expect(await db.select().from(projectMilestones)).toMatchObject([{ invoiceId: null }]);
    expect(await db.select().from(retainers)).toMatchObject([{ id: waiting.id, name: 'Retainer terhapus', status: 'selesai' }]);
  });
});
