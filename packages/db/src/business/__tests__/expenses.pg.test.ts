import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createProject,
  getPostgresDb,
  listExpenseCategories,
  listExpenses,
  registerFile,
  replaceExpense,
  saveExpense,
  storedFiles,
  voidExpense,
  type ExpenseRecord,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';
import { line, setToday, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-03-05';

describe.skipIf(!databaseUrl)('expenses', () => {
  const { state, addClient, saveProfile, draft, issue, pay, spend } = useFinanceDatabase(useClientDatabase());
  beforeEach(() => setToday(TODAY));
  afterEach(() => {
    vi.useRealTimers();
  });

  const base = { spentOn: TODAY, categoryKey: 'tools', amount: 500_000, description: 'Biaya', fund: 'bisnis' } as const;
  const add = (more: object = {}) => saveExpense({ ...base, ...more }, state.actor, op());
  const edit = ({ id, revision }: ExpenseRecord, more: object = {}) => add({ ...more, id, expectedRevision: revision });
  const replace = ({ id, revision }: ExpenseRecord, more: object = {}) =>
    replaceExpense(id, { ...base, reason: 'Salah nominal', ...more }, revision, state.actor, op());
  const addFile = (name = 'nota.pdf') =>
    done(
      registerFile(
        { operationId: op(), store: 'private', originalName: name, contentType: 'application/pdf', byteSize: 1, sha256: 'x' },
        state.actor,
      ),
    );
  const ownerOf = async (id: string) => (await getPostgresDb().select().from(storedFiles).where(eq(storedFiles.id, id)))[0]!.ownerId;

  it('refuses money of nobody, a day to come and a category that is off', async () => {
    expect(await add({ fund: 'titipan' })).toEqual(refused('client_required'));
    expect(await add({ spentOn: '2027-03-06' })).toEqual(refused('future_date'));
    const old = await done(add());
    await state.sql`UPDATE expense_categories SET active = false WHERE key = 'tools'`;
    expect(await add()).toEqual(refused('category_unavailable'));
    // An older expense keeps it.
    expect(await done(edit(old, { description: 'Langganan' }))).toMatchObject({ categoryKey: 'tools', description: 'Langganan' });
    expect((await listExpenses()).items).toMatchObject([{ categoryLabel: 'Tools' }]);
    expect((await listExpenseCategories()).find(({ key }) => key === 'tools')!.active).toBe(false);
  });

  it('says when it advances money for a client, whatever others have paid', async () => {
    await saveProfile();
    const [first, second] = [await addClient(), await addClient({ name: 'PT Contoh Dua' })];
    const invoice = await done(issue(await draft(first.id, [line(1_000, { kind: 'titipan', unit: null })]), TODAY, TODAY));
    await done(pay(invoice.id, TODAY, 1_000));
    const ads = { fund: 'titipan', categoryKey: 'iklan' };
    expect((await done(add({ ...ads, clientId: first.id, amount: 1_000 }))).warning).toBeNull();
    expect((await done(add({ ...ads, clientId: second.id, amount: 1 }))).warning).toBe('talangan');
    expect((await done(add({ ...ads, clientId: first.id, amount: 1 }))).warning).toBe('talangan');
  });

  it('changes only what no report adds up', async () => {
    const client = await addClient();
    const project = await done(
      createProject({ clientId: client.id, name: 'Web', model: 'seed', units: ['creative'], startOn: TODAY }, state.actor, op()),
    );
    // The project says whose it is.
    const stored = await done(add({ projectId: project.id }));
    expect(stored).toMatchObject({ clientId: client.id, warning: null });
    for (const change of [{ amount: 1 }, { spentOn: '2027-03-04' }, { clientId: null, projectId: null }, { projectId: null }]) {
      expect(await edit(stored, change), JSON.stringify(change)).toEqual(refused('expense_locked'));
    }
    expect(await edit(stored, { fund: 'titipan', clientId: client.id })).toEqual(refused('expense_locked'));
    const changed = await done(edit(stored, { categoryKey: 'transport', vendor: 'Contoh Taksi', projectId: project.id }));
    expect(changed).toMatchObject({ categoryKey: 'transport', vendor: 'Contoh Taksi', amount: 500_000, projectId: project.id });
    const other = await addClient({ name: 'PT Contoh Dua' });
    expect(await add({ clientId: other.id, projectId: project.id })).toEqual(refused('project_not_found'));
  });

  it('replaces a wrong one together with its proof, or not at all', async () => {
    const file = await addFile();
    const wrong = await done(add({ proofFileId: file.id, vendor: 'Contoh Toko' }));
    expect(await replace(wrong, { spentOn: '2027-03-06' })).toEqual(refused('future_date'));
    expect(await replace(wrong, { reason: ' ' })).toEqual(refused('reason_required'));
    expect((await listExpenses()).items).toMatchObject([{ id: wrong.id, status: 'sah', proofFileId: file.id, revision: 1 }]);
    expect(await ownerOf(file.id)).toBe(wrong.id);

    const right = await done(replace(wrong, { amount: 550_000 }));
    expect(right).toMatchObject({ amount: 550_000, replacesId: wrong.id, proofFileId: file.id, vendor: 'Contoh Toko' });
    expect(await ownerOf(file.id)).toBe(right.id);
    const [old] = (await listExpenses({ status: 'batal' })).items;
    expect(old).toMatchObject({ id: wrong.id, voidReason: 'Salah nominal', proofFileId: null, replacedById: right.id });
    expect((await listExpenses({ period: '2027-03' })).items.map(({ id }) => id)).toEqual([right.id]);
    expect(await replace(wrong)).toEqual(refused('expense_void'));
  });

  it('gives up a proof that is exchanged, and keeps the one of a cancelled expense', async () => {
    const [first, second] = [await addFile(), await addFile('baru.pdf')];
    const stored = await done(add({ proofFileId: first.id }));
    const changed = await done(edit(stored, { proofFileId: second.id }));
    expect([await ownerOf(first.id), await ownerOf(second.id)]).toEqual([null, stored.id]);
    await done(voidExpense(stored.id, 'Dobel', changed.revision, state.actor, op()));
    expect(await ownerOf(second.id)).toBe(stored.id);
    expect((await listExpenses()).items).toEqual([]);
    expect(await spend(TODAY, 'lainnya', 1)).toMatchObject({ amount: 1 });
  });
});
