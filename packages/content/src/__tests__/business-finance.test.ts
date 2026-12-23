import { describe, expect, it } from 'vitest';
import {
  compareAmounts,
  expenseInputSchema,
  invoiceLineSchema,
  invoiceTotals,
  isReadyToBill,
  paymentInputSchema,
  settlementState,
  settlePayment,
} from '../business';

describe('settlePayment', () => {
  it('splits the tax over services first, then the cash over what is left', () => {
    expect(settlePayment([{ id: 'a', kind: 'jasa', remaining: 10_000_000 }], { cash: 9_800_000, withheld: 200_000 })).toEqual([
      { lineId: 'a', cash: 9_800_000, withheld: 200_000 },
    ]);
    expect(
      settlePayment(
        [
          { id: 'g', kind: 'jasa', remaining: 5_000_000 },
          { id: 't', kind: 'titipan', remaining: 3_000_000 },
        ],
        { cash: 4_000_000, withheld: 0 },
      ),
    ).toEqual([
      { lineId: 'g', cash: 2_500_000, withheld: 0 },
      { lineId: 't', cash: 1_500_000, withheld: 0 },
    ]);
  });

  it('refuses more than what is open', () => {
    expect(() => settlePayment([{ id: 'a', kind: 'jasa', remaining: 100 }], { cash: 101, withheld: 0 })).toThrow(/exceeds_remaining/);
    expect(() => settlePayment([{ id: 't', kind: 'titipan', remaining: 100 }], { cash: 0, withheld: 10 })).toThrow(
      /withheld_exceeds_service/,
    );
  });

  it('never loses a Rupiah or pays a line twice, however the amounts fall', () => {
    let seed = 7;
    const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    for (let round = 0; round < 300; round += 1) {
      const lines = Array.from({ length: 1 + random(6) }, (_, index) => ({
        id: String(index),
        kind: random(3) === 0 ? ('titipan' as const) : ('jasa' as const),
        remaining: random(1_000_003),
      }));
      const service = lines.reduce((sum, line) => sum + (line.kind === 'jasa' ? line.remaining : 0), 0);
      const total = lines.reduce((sum, line) => sum + line.remaining, 0);
      const withheld = random(service + 1);
      const cash = random(total - withheld + 1);
      const parts = settlePayment(lines, { cash, withheld });
      expect(parts.reduce((sum, part) => sum + part.cash, 0)).toBe(cash);
      expect(parts.reduce((sum, part) => sum + part.withheld, 0)).toBe(withheld);
      parts.forEach((part, index) => {
        expect(part.cash + part.withheld).toBeLessThanOrEqual(lines[index]!.remaining);
        if (lines[index]!.kind === 'titipan') expect(part.withheld).toBe(0);
      });
    }
  });
});

it('compares with the month before', () => {
  expect(compareAmounts(12_300_000, 10_000_000)).toEqual({
    current: 12_300_000,
    previous: 10_000_000,
    deltaAmount: 2_300_000,
    deltaPercent: 23,
  });
  expect(compareAmounts(11_800_000, 8_000_000).deltaPercent).toBe(47.5);
  expect(compareAmounts(500_000, 2_000_000).deltaPercent).toBe(-75);
  expect(compareAmounts(500, 0).deltaPercent).toBeNull();
  expect(compareAmounts(500, -100).deltaPercent).toBeNull();
  expect(compareAmounts(100_001, 100_000).deltaPercent).toBe(0);
  expect(compareAmounts(1, 3).deltaPercent).toBe(-66.7);
});

it('knows how far an invoice is paid', () => {
  const state = (settled: number, writtenOff = 0, today = '2027-02-03') =>
    settlementState({ total: 100, settled, writtenOff, dueOn: '2027-02-03', today });
  expect([state(0), state(40), state(100), state(94, 6)]).toEqual(['belum_dibayar', 'sebagian', 'lunas', 'ditutup']);
  expect([state(40, 0, '2027-02-04'), state(100, 0, '2027-02-04'), state(94, 6, '2027-02-04')]).toEqual([
    'terlambat',
    'lunas',
    'ditutup',
  ]);
});

it('adds up lines by kind and refuses lines that cannot be billed', () => {
  const line = { kind: 'jasa' as const, unit: 'creative' as const, description: 'Desain', quantity: 3, unitPrice: 500, discount: 100 };
  expect(invoiceTotals([line, { ...line, kind: 'titipan', quantity: 1 }])).toEqual({ service: 1400, passthrough: 400, total: 1800 });
  const accepts = (change: object) => invoiceLineSchema.safeParse({ ...line, ...change }).success;
  expect(accepts({})).toBe(true);
  expect(accepts({ kind: 'titipan', unit: null })).toBe(true);
  expect(accepts({ unit: null })).toBe(true);
  for (const bad of [{ quantity: 0 }, { quantity: 1.5 }, { discount: 1501 }, { unitPrice: 1_000_000_000_000 }]) {
    expect(accepts(bad), JSON.stringify(bad)).toBe(false);
  }
});

it('refuses payments and expenses of nothing', () => {
  const payment = { receivedOn: '2027-02-02', cashAmount: 0, withheldAmount: 0, method: 'transfer' };
  expect(paymentInputSchema.safeParse(payment).success).toBe(false);
  expect(paymentInputSchema.safeParse({ ...payment, withheldAmount: 1 }).success).toBe(true);
  const expense = { spentOn: '2027-02-02', categoryKey: 'pajak-admin', description: 'Biaya', amount: 1, fund: 'bisnis' };
  expect(expenseInputSchema.safeParse(expense).success).toBe(true);
  for (const bad of [{ amount: 0 }, { proofUrl: 'http://contoh.test' }, { createdBy: 'x' }]) {
    expect(expenseInputSchema.safeParse({ ...expense, ...bad }).success, JSON.stringify(bad)).toBe(false);
  }
});

it('says when a milestone can be billed', () => {
  const step = { amount: 100, billWhen: 'selesai', status: 'selesai', dueOn: null, invoiceId: null } as const;
  const dated = { ...step, billWhen: 'tanggal', status: 'belum', dueOn: '2027-02-03' } as const;
  expect(isReadyToBill(step, '2027-02-03')).toBe(true);
  expect(isReadyToBill(dated, '2027-02-03')).toBe(true);
  for (const not of [{ ...step, status: 'belum' as const }, { ...step, amount: null }, { ...step, invoiceId: 'x' }]) {
    expect(isReadyToBill(not, '2027-02-03')).toBe(false);
  }
  expect(isReadyToBill(dated, '2027-02-02')).toBe(false);
});
