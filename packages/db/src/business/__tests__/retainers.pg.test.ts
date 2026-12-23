import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { randomUuid, type IsoDate, type ProposalDraft, type RetainerStatus } from '@colonyhub/content/business';
import {
  duplicateInvoice,
  generateRetainerDrafts,
  getPostgresDb,
  invoices,
  listRetainerContracts,
  retainers,
  saveRetainer,
  setRetainerStatus,
  voidInvoice,
  type RetainerRecord,
} from '../../index';
import { databaseUrl, done, op, refused } from './client-fixtures';
import { line, setToday } from './finance-fixture-f1';
import { decide, readyDraft, stored, useProposalDatabase } from './proposal-fixtures';

describe.skipIf(!databaseUrl)('retainers', () => {
  const { state, addClient, addSent } = useProposalDatabase();
  afterEach(() => {
    vi.useRealTimers();
  });

  const add = async (more: object = {}): Promise<RetainerRecord> => {
    const { id: clientId } = await addClient();
    return done(saveRetainer({ clientId, name: 'Rawat', lines: [line(1_000_000)], issueDay: 5, ...more }, state.actor, op()));
  };
  const now = async (id: string) => (await getPostgresDb().select().from(retainers).where(eq(retainers.id, id)))[0]!;
  const set = async (id: string, status: RetainerStatus, on: IsoDate) => {
    setToday(on);
    return setRetainerStatus(id, status, (await now(id)).revision, state.actor, op());
  };
  const drafts = () => getPostgresDb().select().from(invoices).orderBy(invoices.retainerPeriod, invoices.createdAt);
  const periods = async () => (await drafts()).filter(({ status }) => status !== 'batal').map(({ retainerPeriod }) => retainerPeriod);
  /** Runs the job on each of these days. */
  const run = async (...days: IsoDate[]) => {
    for (const day of days) await generateRetainerDrafts(day);
  };

  const monthly = (overrides: Partial<ProposalDraft> = {}) => {
    const draft = readyDraft();
    const price = { id: randomUuid(), unit: 'creative', kind: 'jasa', billing: 'bulanan', description: 'Rawat', amount: 2_000_000 } as const;
    return {
      ...draft,
      lines: [...draft.lines, price, { ...price, id: randomUuid(), kind: 'titipan' as const, description: 'Iklan', amount: 500_000 }],
      monthly: { startsOn: null, months: 3, issueDay: 10 },
      ...overrides,
    };
  };

  it('comes from an approved proposal, waits, and bills only once it is active', async () => {
    setToday('2027-01-08');
    const sent = await addSent({ draft: monthly(), validUntil: '2027-02-01' });
    expect(await decide(sent.rawToken, 'setuju')).toEqual(stored());
    const [made] = await getPostgresDb().select().from(retainers);
    // Without a start it starts on the day of the approval.
    expect(made).toMatchObject({ status: 'menunggu', startsOn: '2027-01-08', endsOn: '2027-04-07', issueDay: 10, dueInDays: 14 });
    expect(made!.projectId).not.toBeNull();
    expect(await generateRetainerDrafts('2027-01-31')).toEqual({ created: 0, ended: 0 });
    await done(set(made!.id, 'aktif', '2027-01-09'));
    expect(await generateRetainerDrafts('2027-01-09')).toEqual({ created: 0, ended: 0 });
    expect(await generateRetainerDrafts('2027-01-10')).toEqual({ created: 1, ended: 0 });
    const [invoice] = await drafts();
    expect(invoice).toMatchObject({
      status: 'draft',
      number: null,
      kind: 'retainer',
      retainerPeriod: '2027-01',
      issueOn: '2027-01-10',
      dueOn: '2027-01-24',
      serviceTotal: 2_000_000,
      passthroughTotal: 500_000,
      projectId: made!.projectId,
      leadId: sent.lead.id,
    });
    // Three months are three invoices, and then it is over.
    await run('2027-02-10', '2027-03-10', '2027-04-07', '2027-04-30');
    expect(await periods()).toEqual(['2027-01', '2027-02', '2027-03']);
    expect((await now(made!.id)).status).toBe('selesai');
  });

  it('goes on without an end when the proposal has none, and is not made without monthly prices', async () => {
    setToday('2027-01-08');
    const endless = monthly({ monthly: { startsOn: '2027-02-01', months: null, issueDay: 1 } });
    await decide((await addSent({ draft: endless, validUntil: '2027-02-01' })).rawToken, 'setuju');
    await decide((await addSent({ validUntil: '2027-02-01' })).rawToken, 'setuju');
    expect(await getPostgresDb().select().from(retainers)).toMatchObject([{ startsOn: '2027-02-01', endsOn: null }]);
  });

  it('bills the last day of a month that is too short', async () => {
    const { id } = await add({ issueDay: 31 });
    await done(set(id, 'aktif', '2027-02-10'));
    await run('2027-02-27');
    expect(await periods()).toEqual([]);
    await run('2027-02-28');
    expect(await periods()).toEqual(['2027-02']);
  });

  it.each([
    ['2027-03-20', 5, 3, ['2027-03', '2027-04', '2027-05']],
    ['2027-03-01', 31, 2, ['2027-03', '2027-04']],
    ['2027-01-31', 1, 1, ['2027-01']],
    ['2027-01-29', 28, 2, ['2027-01', '2027-02']],
  ] as const)('that starts on %s and is billed on day %i for %i months gives as many invoices', async (startsOn, issueDay, months, expected) => {
    setToday('2027-01-01');
    const draft = monthly({ monthly: { startsOn, months, issueDay } });
    await decide((await addSent({ draft, validUntil: '2027-02-01' })).rawToken, 'setuju');
    const [made] = await getPostgresDb().select().from(retainers);
    await done(set(made!.id, 'aktif', '2027-01-02'));
    await run('2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31', '2027-06-30', '2027-07-31');
    expect(await periods()).toEqual(expected);
  });

  it('makes one draft per month however often and however many at once it runs', async () => {
    const [first, second] = [await add(), await add({ name: 'Iklan' })];
    for (const { id } of [first, second]) await done(set(id, 'aktif', '2027-02-01'));
    const results = await Promise.all([1, 2, 3].map(() => generateRetainerDrafts('2027-02-05')));
    expect(results.reduce((sum, { created }) => sum + created, 0)).toBe(2);
    await run('2027-02-05', '2027-02-06');
    expect(await periods()).toEqual(['2027-02', '2027-02']);
  });

  it('catches up after the job was off', async () => {
    const { id } = await add();
    await done(set(id, 'aktif', '2027-02-01'));
    await run('2027-03-05');
    expect(await periods()).toEqual(['2027-02', '2027-03']);
  });

  it('does not bill the months of a pause, nor make again what someone cancelled', async () => {
    const { id } = await add();
    await done(set(id, 'aktif', '2027-02-01'));
    await run('2027-02-05');
    await done(set(id, 'jeda', '2027-02-10'));
    await run('2027-03-05', '2027-04-05');
    await done(set(id, 'aktif', '2027-05-20'));
    await run('2027-05-20');
    expect(await periods()).toEqual(['2027-02', '2027-05']);
    const may = (await drafts()).at(-1)!;
    await done(voidInvoice(may.id, 'Tidak ditagih', may.revision, state.actor, op()));
    await run('2027-05-21', '2027-05-31');
    expect(await periods()).toEqual(['2027-02']);
    // Someone can still bill it by hand, once.
    expect(await done(duplicateInvoice(may.id, state.actor, op()))).toMatchObject({ retainerPeriod: '2027-05', status: 'draft' });
    expect(await duplicateInvoice(may.id, state.actor, op())).toEqual(refused('already_billed'));
  });

  it('goes on with the next month when it is resumed in one that was billed', async () => {
    const { id } = await add();
    await done(set(id, 'aktif', '2027-02-01'));
    await run('2027-02-05');
    await done(set(id, 'jeda', '2027-02-10'));
    expect(await done(set(id, 'aktif', '2027-02-12'))).toMatchObject({ nextPeriod: '2027-03' });
    await run('2027-02-28', '2027-03-05');
    expect(await periods()).toEqual(['2027-02', '2027-03']);
  });

  it('waits for the month it starts in, and shows its end among the renewals while it is active', async () => {
    const { id, clientId } = await add({ startsOn: '2027-03-01', endsOn: '2027-04-30' });
    expect(await listRetainerContracts({ clientId })).toEqual([]);
    expect(await done(set(id, 'aktif', '2027-01-15'))).toMatchObject({ nextPeriod: '2027-03' });
    await run('2027-01-31', '2027-02-28');
    expect(await periods()).toEqual([]);
    expect(await listRetainerContracts({ clientId })).toEqual([
      { retainerId: id, clientId, clientName: 'PT Contoh Satu', name: 'Rawat', expiresOn: '2027-04-30' },
    ]);
    await run('2027-03-05', '2027-04-05', '2027-05-05');
    expect(await periods()).toEqual(['2027-03', '2027-04']);
    expect((await now(id)).status).toBe('selesai');
    expect(await set(id, 'aktif', '2027-05-06')).toEqual(refused('retainer_ended'));
  });

  it('allows only the steps of the data contract', async () => {
    const { id } = await add();
    expect(await set(id, 'jeda', '2027-02-01')).toEqual(refused('retainer_transition'));
    await done(set(id, 'aktif', '2027-02-01'));
    expect(await set(id, 'menunggu', '2027-02-01')).toEqual(refused('retainer_transition'));
    expect(await done(set(id, 'selesai', '2027-02-01'))).toMatchObject({ status: 'selesai' });
  });
});
