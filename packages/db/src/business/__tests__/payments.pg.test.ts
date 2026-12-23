import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  getFinanceSummary,
  getInvoice,
  getPostgresDb,
  paymentAllocations,
  registerFile,
  storedFiles,
  voidPayment,
  writeOffInvoice,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';
import { line, setToday, useFinanceDatabase } from './finance-fixture-f1';

const TODAY = '2027-03-05';

describe.skipIf(!databaseUrl)('payments', () => {
  const { state, addClient, saveProfile, draft, issue, pay } = useFinanceDatabase(useClientDatabase());
  beforeEach(async () => {
    setToday(TODAY);
    await saveProfile();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  const addInvoice = async (lines = [line(10_000_000)]) =>
    done(issue(await draft((await addClient()).id, lines), '2027-02-20', '2027-03-06'));
  const now = async (id: string) => (await getInvoice(id))!.invoice;
  const income = async () => (await getFinanceSummary('2027-03', TODAY)).income.current;
  const writeOff = async (id: string, input: { writtenOffOn: string; reason: string } | null) =>
    writeOffInvoice(id, input, (await now(id)).revision, state.actor, op());

  it('stores one payment when the same request arrives five times at once', async () => {
    const { id } = await addInvoice();
    const operationId = op();
    const results = await Promise.all(Array.from({ length: 5 }, () => pay(id, TODAY, 6_000_000, {}, operationId)));
    expect(results.every((result) => result.ok)).toBe(true);
    expect(results.filter((result) => result.ok && !result.replayed)).toHaveLength(1);
    expect((await getInvoice(id))!.payments).toHaveLength(1);
    expect(await income()).toBe(6_000_000);
  });

  it('never takes more than what is open from payments that arrive together', async () => {
    // Several rounds on real connections, because a race does not show every time.
    for (let round = 0; round < 5; round += 1) {
      const { id } = await addInvoice();
      const results = await Promise.all([pay(id, TODAY, 6_000_000), pay(id, TODAY, 6_000_000)]);
      expect(results.filter((result) => result.ok)).toHaveLength(1);
      expect(results).toContainEqual(refused('exceeds_remaining'));
      expect(await now(id)).toMatchObject({ remaining: 4_000_000, cashPaid: 6_000_000 });
    }
  });

  it('asks before it stores what looks like the same payment', async () => {
    const { id } = await addInvoice();
    await done(pay(id, TODAY, 1_000_000));
    expect(await pay(id, TODAY, 1_000_000)).toEqual(refused('possible_duplicate'));
    await done(pay(id, TODAY, 1_000_000, { allowDuplicate: true }));
    await done(pay(id, '2027-03-04', 1_000_000));
    expect((await now(id)).remaining).toBe(7_000_000);
  });

  it('settles with the tax that the client kept back, which is no income', async () => {
    const { id } = await addInvoice();
    await done(pay(id, TODAY, 9_800_000, { withheldAmount: 200_000 }));
    expect(await now(id)).toMatchObject({ state: 'lunas', remaining: 0, cashPaid: 9_800_000, withheld: 200_000 });
    expect(await income()).toBe(9_800_000);
    const mixed = await addInvoice([line(100), line(900, { kind: 'titipan', unit: null })]);
    expect(await pay(mixed.id, TODAY, 0, { withheldAmount: 101 })).toEqual(refused('withheld_exceeds_service'));
  });

  it('is refused for a day to come, and unless the invoice is issued', async () => {
    const issued = await addInvoice();
    expect(await pay(issued.id, '2027-03-06', 1)).toEqual(refused('future_date'));
    // Before the invoice was issued is possible: a client can pay early.
    await done(pay(issued.id, '2027-01-02', 1));
    expect(await pay((await draft(issued.clientId, [line(100)])).id, TODAY, 1)).toEqual(refused('invoice_not_issued'));
  });

  it('leaves every report when it is cancelled, and keeps its split', async () => {
    const { id } = await addInvoice([line(1_000), line(3_000, { kind: 'titipan', unit: null })]);
    const payment = await done(pay(id, TODAY, 400));
    expect(await voidPayment(payment.id, ' ', state.actor, op())).toEqual(refused('reason_required'));
    expect(await done(voidPayment(payment.id, 'Salah catat', state.actor, op()))).toMatchObject({ status: 'batal', voidReason: 'Salah catat' });
    expect(await voidPayment(payment.id, 'Lagi', state.actor, op())).toEqual(refused('payment_void'));
    expect(await now(id)).toMatchObject({ remaining: 4_000, state: 'belum_dibayar' });
    expect(await getFinanceSummary('2027-03', TODAY)).toMatchObject({ income: { current: 0 }, passthrough: null });
    const parts = await getPostgresDb().select().from(paymentAllocations).where(eq(paymentAllocations.paymentId, payment.id));
    expect(parts.map(({ cashAmount }) => cashAmount).sort()).toEqual([100, 300]);
    await done(pay(id, TODAY, 4_000));
    expect((await now(id)).state).toBe('lunas');
  });

  it('writes off exactly what is open, and takes it back', async () => {
    const { id } = await addInvoice();
    const payment = await done(pay(id, TODAY, 9_993_500));
    const input = { writtenOffOn: TODAY, reason: 'Biaya transfer' };
    expect(await writeOff(id, { ...input, reason: ' ' })).toEqual(refused('reason_required'));
    expect(await writeOff(id, { ...input, writtenOffOn: '2027-03-06' })).toEqual(refused('future_date'));
    expect(await writeOff(id, null)).toEqual(refused('not_written_off'));
    expect(await done(writeOff(id, input))).toMatchObject({ writtenOffAmount: 6_500, state: 'ditutup', remaining: 0 });
    expect(await income()).toBe(9_993_500);
    expect(await pay(id, TODAY, 1)).toEqual(refused('exceeds_remaining'));
    expect(await writeOff(id, input)).toEqual(refused('already_written_off'));
    // A cancelled payment is open again, without what was written off.
    await done(voidPayment(payment.id, 'Salah', state.actor, op()));
    expect((await now(id)).remaining).toBe(9_993_500);
    expect(await pay(id, TODAY, 9_993_501)).toEqual(refused('exceeds_remaining'));
    await done(pay(id, TODAY, 9_993_500));
    expect(await done(writeOff(id, null))).toMatchObject({ writtenOffAmount: 0, remaining: 6_500, state: 'sebagian' });
    await done(pay(id, TODAY, 6_500));
    expect(await writeOff(id, input)).toEqual(refused('nothing_remaining'));
  });

  it('takes a proof only from the person who uploaded it', async () => {
    const { id } = await addInvoice();
    const upload = { operationId: op(), store: 'private', originalName: 'a.pdf', contentType: 'application/pdf', byteSize: 1, sha256: 'x' } as const;
    const file = await done(registerFile(upload, state.other));
    expect(await pay(id, TODAY, 5, { proofFileId: file.id })).toEqual(refused('proof_unavailable'));
    expect((await now(id)).remaining).toBe(10_000_000);
    const own = await done(registerFile({ ...upload, operationId: op() }, state.actor));
    const payment = await done(pay(id, TODAY, 5, { proofFileId: own.id }));
    const [row] = await getPostgresDb().select().from(storedFiles).where(eq(storedFiles.id, own.id));
    expect(row).toMatchObject({ ownerType: 'payment', ownerId: payment.id });
  });
});
