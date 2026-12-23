import { vi } from 'vitest';
import { randomUuid, type InvoiceLineInput, type IsoDate, type LeadSource, type PaymentInput } from '@colonyhub/content/business';
import {
  issueInvoice,
  recordPayment,
  saveBusinessProfile,
  saveExpense,
  saveInvoiceDraft,
  voidPayment,
  type Actor,
  type ExpenseRecord,
  type InvoiceRecord,
  type PaymentRecord,
} from '../../index';
import { done, op, useClientDatabase } from './client-fixtures';

/** Only the date is made up, so the database and its time limits work as always. */
export function setToday(date: IsoDate): void {
  // A second useFakeTimers would keep the first date.
  vi.useRealTimers();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(`${date}T03:00:00Z`) });
}

export const line = (unitPrice: number, more: Partial<InvoiceLineInput> = {}): InvoiceLineInput => ({
  kind: 'jasa',
  unit: 'creative',
  description: 'Pekerjaan',
  quantity: 1,
  unitPrice,
  discount: 0,
  ...more,
});

export const PROFILE = {
  legalName: 'PT Contoh Koloni',
  address: 'Jl. Contoh 1',
  email: 'tagihan@contoh.test',
  phone: '021 555 0101',
  taxId: null,
  bankAccounts: [{ bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Koloni' }],
  documentFooter: { id: 'Terima kasih', en: 'Thank you' },
};

export function useFinanceDatabase<T extends ReturnType<typeof useClientDatabase>>(base: T) {
  const { state } = base;
  const by = (actor?: Actor) => actor ?? state.actor;

  const saveProfile = () => done(saveBusinessProfile(PROFILE, 0, state.actor, op(), { confirmBankChange: true }));
  const draft = (clientId: string, lines: InvoiceLineInput[], more: object = {}): Promise<InvoiceRecord> =>
    done(saveInvoiceDraft({ clientId, lines, ...more }, state.actor, op()));
  const issue = (invoice: InvoiceRecord, issueOn: IsoDate, dueOn: IsoDate) =>
    issueInvoice(invoice.id, { issueOn, dueOn }, invoice.revision, state.actor, op());
  const pay = (invoiceId: string, receivedOn: IsoDate, cashAmount: number, more: Partial<PaymentInput> = {}, operationId = op()) =>
    recordPayment({ invoiceId, receivedOn, cashAmount, withheldAmount: 0, method: 'transfer', ...more }, state.actor, operationId);
  const spend = (spentOn: IsoDate, categoryKey: string, amount: number, more: object = {}, actor?: Actor): Promise<ExpenseRecord> =>
    done(saveExpense({ spentOn, categoryKey, amount, description: 'Biaya', fund: 'bisnis', ...more }, by(actor), op()));

  return {
    ...base,
    saveProfile,
    draft,
    issue,
    pay,
    spend,
    /** The reference data of the data contract, on 5 March 2027. */
    async addF1() {
      setToday('2027-03-05');
      await saveProfile();
      const billed = async (name: string, source: LeadSource, issueOn: IsoDate, dueOn: IsoDate, lines: InvoiceLineInput[]) => {
        const lead = await base.addLead({ clientName: name, contact: `${randomUuid()}@contoh.test`, source });
        return done(issue(await draft(lead.clientId, lines, { leadId: lead.id }), issueOn, dueOn));
      };
      const first = await billed('PT Contoh Satu', 'referensi', '2027-01-05', '2027-01-19', [
        line(6_000_000),
        line(4_000_000, { unit: 'web-development' }),
      ]);
      const second = await billed('PT Contoh Dua', 'instagram', '2027-01-20', '2027-02-03', [
        line(5_000_000, { unit: 'growth' }),
        line(3_000_000, { kind: 'titipan', unit: null, description: 'Budget iklan' }),
      ]);
      const third = await billed('PT Contoh Tiga', 'artikel', '2027-02-01', '2027-02-15', [line(10_000_000, { unit: 'strategy' })]);
      const payments: PaymentRecord[] = [
        await done(pay(first.id, '2027-01-10', 10_000_000)),
        await done(pay(second.id, '2027-02-02', 4_000_000)),
        await done(pay(third.id, '2027-02-15', 9_800_000, { withheldAmount: 200_000 })),
      ];
      await spend('2027-01-12', 'freelancer', 2_000_000);
      await spend('2027-02-05', 'tools', 500_000);
      await spend('2027-02-10', 'iklan', 1_000_000, { fund: 'titipan', clientId: second.clientId });
      // What must not count.
      await draft(first.clientId, [line(99_000_000)]);
      const mistake = await done(pay(second.id, '2027-02-03', 1_000_000));
      await done(voidPayment(mistake.id, 'Salah catat', state.actor, op()));
      return { first, second, third, payments };
    },
  };
}
