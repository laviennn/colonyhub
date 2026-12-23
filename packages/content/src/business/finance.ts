import { z } from 'zod';
import { httpsUrlSchema, isoDateSchema, UNIT_SLUGS, type IsoDate, type UnitSlug } from './common';
import { clearable, idSchema, paragraph, requiredLine, requiredParagraph } from './fields';
import { allocateProRata, rupiahSchema } from './money';
import type { BankAccount } from './profile';
import type { BillWhen, MilestoneStatus } from './projects';

/* Invoices, payments, expenses and retainers. The formulas follow "Rumus uang" of the data contract. */

export const INVOICE_KINDS = ['dp', 'termin', 'pelunasan', 'retainer', 'lainnya'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const INVOICE_STATUSES = ['draft', 'terbit', 'batal'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

/** `ditutup` means that the rest was written off, so it was never paid in full. */
export const SETTLEMENT_STATES = ['belum_dibayar', 'sebagian', 'lunas', 'ditutup', 'terlambat'] as const;
export type SettlementState = (typeof SETTLEMENT_STATES)[number];
/** What a list shows. Only the status is stored, the rest is worked out. */
export const INVOICE_STATES = ['draft', ...SETTLEMENT_STATES, 'batal'] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];

/** `titipan` is money of the client that is passed on. It is never income. */
export const LINE_KINDS = ['jasa', 'titipan'] as const;
export type LineKind = (typeof LINE_KINDS)[number];

export const PAYMENT_METHODS = ['transfer', 'tunai', 'lainnya'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

/** Payments and expenses are never deleted, only cancelled. */
export const MONEY_STATUSES = ['sah', 'batal'] as const;
export type MoneyStatus = (typeof MONEY_STATUSES)[number];

export const EXPENSE_FUNDS = ['bisnis', 'titipan'] as const;
export type ExpenseFund = (typeof EXPENSE_FUNDS)[number];

/** The categories that came with the database have Indonesian labels there. */
const CATEGORY_LABELS: Record<string, string> = {
  operasional: 'Operations',
  iklan: 'Ads & promotion',
  'pajak-admin': 'Taxes & administration',
  pengembalian: 'Client refunds',
  lainnya: 'Other',
};
export const expenseCategoryLabel = ({ key, label }: { key: string; label: string }): string => CATEGORY_LABELS[key] ?? label;

export const RETAINER_STATUSES = ['menunggu', 'aktif', 'jeda', 'selesai'] as const;
export type RetainerStatus = (typeof RETAINER_STATUSES)[number];

export const BREAKDOWNS = ['unit', 'klien', 'model', 'asal', 'kategori'] as const;
export type Breakdown = (typeof BREAKDOWNS)[number];

/** What an issued invoice prints. It stays the same when the profile or the client changes. */
export type InvoiceBillingSnapshot = {
  issuer: { legalName: string; address: string; email: string; phone: string; taxId: string | null };
  bankAccounts: BankAccount[];
  footer: string;
  client: { name: string; address: string | null; taxId: string | null };
  projectName: string | null;
};

/* ---------------------------------------------------------------- schemas */

/** Above one trillion the product is refused, long before a number could lose a Rupiah. */
export function lineAmount({ quantity, unitPrice, discount }: { quantity: number; unitPrice: number; discount: number }): number {
  return quantity * unitPrice - discount;
}

export const invoiceLineSchema = z
  .object({
    kind: z.enum(LINE_KINDS),
    unit: z.enum(UNIT_SLUGS).nullable(),
    description: requiredLine(600),
    quantity: z.number().int('The quantity must be a whole number.').min(1, 'The quantity must be at least 1.').max(100_000, 'The quantity can be at most 100,000.'),
    unitPrice: rupiahSchema,
    discount: rupiahSchema,
  })
  .strict()
  .superRefine((row, context) => {
    const report = (path: string, message: string) => context.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (row.kind === 'jasa' && row.unit === null) report('unit', 'Choose a unit for this service line.');
    const amount = lineAmount(row);
    if (amount < 0) report('discount', 'The discount cannot be more than the price of this line.');
    if (!rupiahSchema.safeParse(Math.max(amount, 0)).success) report('unitPrice', 'A line can be at most Rp1.000.000.000.000.');
  });
export type InvoiceLineInput = z.output<typeof invoiceLineSchema>;

const linesSchema = z.array(invoiceLineSchema).max(100, 'At most 100 lines.');

/** `lines` is always the whole list. The client of a stored draft cannot change. */
export const invoiceDraftSchema = z
  .object({
    clientId: idSchema,
    projectId: clearable(idSchema),
    leadId: clearable(idSchema),
    model: z.enum(['seed', 'grow', 'scale']).nullable().optional(),
    locale: z.enum(['en', 'id']).optional(),
    notes: clearable(paragraph(4000)),
    lines: linesSchema,
  })
  .strict();
export type InvoiceDraftInput = z.output<typeof invoiceDraftSchema>;

export const issueInputSchema = z.object({ issueOn: isoDateSchema, dueOn: isoDateSchema }).strict();
export type IssueInput = z.output<typeof issueInputSchema>;

export const reasonSchema = requiredParagraph(500);

/** The amount is not asked for: it is always everything that is still open. */
export const writeOffSchema = z.object({ writtenOffOn: isoDateSchema, reason: reasonSchema }).strict();
export type WriteOffInput = z.output<typeof writeOffSchema>;

export const paymentInputSchema = z
  .object({
    receivedOn: isoDateSchema,
    cashAmount: rupiahSchema,
    /** Tax that the client kept back and pays for us. */
    withheldAmount: rupiahSchema,
    method: z.enum(PAYMENT_METHODS),
    reference: clearable(requiredLine(200)),
    proofFileId: clearable(idSchema),
    /** Someone has seen the warning that this payment looks like one that is there already. */
    allowDuplicate: z.boolean().optional(),
  })
  .strict()
  .superRefine(({ cashAmount, withheldAmount }, context) => {
    if (cashAmount + withheldAmount > 0) return;
    context.addIssue({ code: z.ZodIssueCode.custom, path: ['cashAmount'], message: 'Enter an amount above Rp0.' });
  });
export type PaymentInput = z.output<typeof paymentInputSchema>;

/** Missing fields keep what is stored, also in the replacement of an expense. */
export const expenseInputSchema = z
  .object({
    spentOn: isoDateSchema,
    categoryKey: z.string().regex(/^[a-z][a-z-]{0,39}$/, 'The category is not valid.'),
    description: requiredLine(500),
    amount: rupiahSchema.refine((amount) => amount > 0, 'Enter an amount above Rp0.'),
    fund: z.enum(EXPENSE_FUNDS),
    clientId: clearable(idSchema),
    projectId: clearable(idSchema),
    teamMemberId: clearable(idSchema),
    vendor: clearable(requiredLine(160)),
    proofFileId: clearable(idSchema),
    proofUrl: clearable(httpsUrlSchema),
  })
  .strict();
export type ExpenseInput = z.output<typeof expenseInputSchema>;

/** The client of a stored retainer cannot change. */
export const retainerInputSchema = z
  .object({
    clientId: idSchema,
    projectId: clearable(idSchema),
    leadId: clearable(idSchema),
    name: requiredLine(200),
    model: z.enum(['seed', 'grow', 'scale']).nullable().optional(),
    lines: linesSchema.min(1, 'Enter at least one line.'),
    issueDay: z.number().int().min(1, 'Enter a day from 1 to 31.').max(31, 'Enter a day from 1 to 31.'),
    dueInDays: z.number().int().min(0, 'Enter a number from 0 to 365.').max(365, 'Enter a number from 0 to 365.').optional(),
    startsOn: clearable(isoDateSchema),
    endsOn: clearable(isoDateSchema),
  })
  .strict();
export type RetainerInput = z.output<typeof retainerInputSchema>;

/* ------------------------------------------------------------------ rules */

export function invoiceTotals(
  lines: readonly Pick<InvoiceLineInput, 'kind' | 'quantity' | 'unitPrice' | 'discount'>[],
): { service: number; passthrough: number; total: number } {
  const sumOf = (kind: LineKind) => lines.reduce((sum, row) => (row.kind === kind ? sum + lineAmount(row) : sum), 0);
  const [service, passthrough] = [sumOf('jasa'), sumOf('titipan')];
  const total = service + passthrough;
  if (![service, passthrough, total].every((amount) => Number.isSafeInteger(amount) && amount >= 0)) {
    throw new RangeError('Amounts must be whole, not negative and small enough to add up exactly.');
  }
  return { service, passthrough, total };
}

/**
 * Splits a payment over the lines of its invoice: first the tax that was kept back, over what is open on
 * services, then the cash over what is open on every line after that.
 */
export function settlePayment(
  lines: readonly { id: string; kind: LineKind; remaining: number }[],
  { cash, withheld }: { cash: number; withheld: number },
): { lineId: string; cash: number; withheld: number }[] {
  const open = (kinds: readonly LineKind[]) =>
    lines.reduce((sum, line) => (kinds.includes(line.kind) ? sum + line.remaining : sum), 0);
  if (cash + withheld > open(LINE_KINDS)) throw new RangeError('exceeds_remaining');
  if (withheld > open(['jasa'])) throw new RangeError('withheld_exceeds_service');
  const kept = allocateProRata(lines.map(({ kind, remaining }) => (kind === 'jasa' ? remaining : 0)), withheld);
  const paid = allocateProRata(lines.map(({ remaining }, index) => remaining - kept[index]!), cash);
  return lines.map(({ id }, index) => ({ lineId: id, cash: paid[index]!, withheld: kept[index]! }));
}

/** An invoice that is due today is not late yet. */
export function settlementState(input: {
  total: number;
  settled: number;
  writtenOff: number;
  dueOn: IsoDate;
  today: IsoDate;
}): SettlementState {
  const { total, settled, writtenOff, dueOn, today } = input;
  if (total - settled - writtenOff <= 0) return writtenOff > 0 ? 'ditutup' : 'lunas';
  if (dueOn < today) return 'terlambat';
  return settled > 0 ? 'sebagian' : 'belum_dibayar';
}

export type Compared = { current: number; previous: number; deltaAmount: number; deltaPercent: number | null };

/** `part` as a percentage of a positive `whole` with one decimal, halves away from zero. */
export function percentOf(part: number, whole: number): number {
  const size = BigInt(whole);
  const doubled = BigInt(Math.abs(part)) * 2000n;
  const tenths = Number((doubled + size) / (2n * size));
  return tenths === 0 ? 0 : (part < 0 ? -tenths : tenths) / 10;
}

/** There is no percentage of nothing, nor of a loss. */
export function compareAmounts(current: number, previous: number): Compared {
  const deltaAmount = current - previous;
  return { current, previous, deltaAmount, deltaPercent: previous > 0 ? percentOf(deltaAmount, previous) : null };
}

/** `invoiceId` is null for a milestone that has no invoice, also when an earlier one was cancelled. */
export function isReadyToBill(
  milestone: { amount: number | null; billWhen: BillWhen; status: MilestoneStatus; dueOn: IsoDate | null; invoiceId: string | null },
  today: IsoDate,
): boolean {
  const { amount, billWhen, status, dueOn, invoiceId } = milestone;
  if (!amount || invoiceId !== null) return false;
  return billWhen === 'selesai' ? status === 'selesai' : dueOn !== null && dueOn <= today;
}

/* ----------------------------------------------------------------- texts */

/** The names of units in the breakdowns, without the word Unit. */
export const FINANCE_UNIT_LABELS: Record<UnitSlug, string> = {
  strategy: 'Strategy',
  creative: 'Creative',
  'web-development': 'Build',
  growth: 'Growth',
  social: 'Social',
  'data-analytics': 'Data',
};

/** What to tell the person whose change was refused, for every code. */
export const FINANCE_MESSAGES = {
  project_not_found: 'This project does not belong to the chosen client.',
  lead_not_found: 'This lead does not belong to the chosen client.',
  client_fixed: 'The client cannot be changed. Cancel this record, then create a new one.',
  source_fixed: 'The project and lead of this draft follow its milestone or retainer, so they cannot be changed.',
  invoice_locked: 'An issued or cancelled invoice cannot be changed.',
  invoice_not_issued: 'This invoice is not issued yet or has been cancelled.',
  invoice_void: 'This invoice is already cancelled.',
  invoice_not_void: 'Only a cancelled invoice can be duplicated.',
  has_payments: 'This invoice still has payments. Cancel the payments first.',
  profile_incomplete: 'Complete the business profile and add at least one bank account in Settings before issuing an invoice.',
  total_zero: 'The invoice total is still Rp0. Enter a price on at least one line.',
  due_before_issue: 'The due date cannot be earlier than the issue date.',
  already_billed: 'This milestone or month already has another active invoice.',
  milestone_without_amount: 'This milestone has no amount to bill.',
  milestone_unfinished: 'This project is closed and this milestone is not finished, so it cannot be billed.',
  reason_required: 'Write a reason.',
  future_date: 'The date cannot be after today.',
  future_period: 'This month has not started. Choose this month or an earlier one.',
  amount_required: 'Enter an amount above Rp0.',
  exceeds_remaining: 'The amount is more than what is due on this invoice.',
  withheld_exceeds_service: 'The tax withheld is more than what is due for services on this invoice.',
  possible_duplicate: 'This invoice already has a payment with the same date and amount. Check it first, then confirm if it really is a different one.',
  payment_void: 'This payment is already cancelled.',
  nothing_remaining: 'There is no amount due to write off.',
  already_written_off: 'The rest of this invoice is already written off. Undo the write-off first.',
  not_written_off: 'The rest of this invoice is not written off.',
  proof_unavailable: 'This proof file cannot be used. Upload the file again.',
  client_required: 'Choose the client these funds belong to.',
  category_unavailable: 'This category does not exist or is inactive. Choose another one.',
  member_not_found: 'This team member does not exist. Choose another one.',
  expense_locked: 'The amount, date, fund, client and project cannot be changed directly. Use Correct so that the old record is kept.',
  expense_void: 'This expense is already cancelled.',
  ends_before_start: 'The end date cannot be earlier than the start date.',
  retainer_ended: 'This retainer has ended.',
  retainer_running: 'Pause this retainer before changing its start date.',
  retainer_transition: 'The status of this retainer cannot be changed to that choice.',
} as const;
export type FinanceRefusalCode = keyof typeof FINANCE_MESSAGES;
