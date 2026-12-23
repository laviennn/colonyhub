import { and, eq, sql } from 'drizzle-orm';
import {
  settlePayment,
  todayJakarta,
  type FinanceRefusalCode,
  type LineKind,
  type PaymentInput,
  type WriteOffInput,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { conflict, NOT_FOUND, recordClientActivity } from './client-lock';
import { attachFile } from './files';
import { exactNumber, lockInvoice, refusal } from './finance-shared';
import { findInvoice, type InvoiceRecord } from './invoices';
import { runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import { invoices, paymentAllocations, payments } from './schema';

export type PaymentRecord = typeof payments.$inferSelect;

async function findPayment(tx: Pick<BusinessTx, 'select'>, id: string): Promise<PaymentRecord | null> {
  const [payment] = await tx.select().from(payments).where(eq(payments.id, id));
  return payment ?? null;
}

/** What is open on each line, without what was written off, which belongs to no line. */
async function openLines(tx: BusinessTx, invoiceId: string): Promise<{ id: string; kind: LineKind; remaining: number }[]> {
  const { rows } = await tx.execute<{ id: string; kind: LineKind; remaining: string }>(sql`
    select l.id, l.kind, (l.amount - coalesce(sum(a.cash_amount + a.withheld_amount) filter (where p.status = 'sah'), 0))::bigint as remaining
    from invoice_lines l
    left join payment_allocations a on a.invoice_line_id = l.id
    left join payments p on p.id = a.payment_id
    where l.invoice_id = ${invoiceId}
    group by l.id
    order by l.sort`);
  return rows.map(({ id, kind, remaining }) => ({ id, kind, remaining: exactNumber(remaining) }));
}

/** An open form of the invoice shows what is left to pay, so that has to be read again after this. */
async function touchInvoice(tx: BusinessTx, { id, revision }: { id: string; revision: number }): Promise<void> {
  await tx.update(invoices).set({ revision: revision + 1, updatedAt: new Date() }).where(eq(invoices.id, id));
}

/**
 * Stores a payment with its split over the lines. The invoice is locked before anything is counted, so
 * payments that arrive together are counted one after the other.
 */
export async function recordPayment(
  input: PaymentInput & { invoiceId: string },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PaymentRecord>> {
  const { invoiceId, receivedOn, cashAmount, withheldAmount, method, reference, proofFileId, allowDuplicate } = input;
  const createdBy = actor.userId;
  if (!createdBy) throw new Error('Only a signed-in user can record a payment.');
  return runMutation({
    actor,
    operationId,
    kind: 'payment.create',
    input,
    run: async (tx) => {
      const locked = await lockInvoice(tx, invoiceId);
      if ('ok' in locked) return locked;
      const { client, invoice } = locked;
      if (invoice.status !== 'terbit') return refusal('invoice_not_issued');
      if (receivedOn > todayJakarta()) return refusal('future_date', 'receivedOn');
      if (cashAmount + withheldAmount <= 0) return refusal('amount_required', 'cashAmount');
      const { remaining } = (await findInvoice(tx, invoice.id))!;
      if (cashAmount + withheldAmount > remaining) return refusal('exceeds_remaining', 'cashAmount');
      let parts: ReturnType<typeof settlePayment>;
      try {
        parts = settlePayment(await openLines(tx, invoice.id), { cash: cashAmount, withheld: withheldAmount });
      } catch (error) {
        const code = (error as Error).message;
        if (code !== 'withheld_exceeds_service') throw error;
        return refusal(code satisfies FinanceRefusalCode, 'withheldAmount');
      }
      if (!allowDuplicate) {
        const [same] = await tx
          .select({ id: payments.id })
          .from(payments)
          .where(
            and(
              eq(payments.invoiceId, invoice.id),
              eq(payments.receivedOn, receivedOn),
              eq(payments.cashAmount, cashAmount),
              eq(payments.withheldAmount, withheldAmount),
              eq(payments.status, 'sah'),
            ),
          )
          .limit(1);
        if (same) return refusal('possible_duplicate');
      }
      const [created] = await tx
        .insert(payments)
        .values({ invoiceId: invoice.id, receivedOn, cashAmount, withheldAmount, method, reference, proofFileId, createdBy })
        .returning({ id: payments.id });
      const paymentId = created!.id;
      await tx.insert(paymentAllocations).values(
        parts
          .filter(({ cash, withheld }) => cash + withheld > 0)
          .map(({ lineId, cash, withheld }) => ({ paymentId, invoiceLineId: lineId, cashAmount: cash, withheldAmount: withheld })),
      );
      if (proofFileId && !(await attachFile(tx, { fileId: proofFileId, ownerType: 'payment', ownerId: paymentId, actor }))) {
        return refusal('proof_unavailable', 'proofFileId');
      }
      await touchInvoice(tx, invoice);
      await recordClientActivity(tx, client.id, receivedOn);
      await writeAudit(tx, { actor, action: 'payment.create', entityType: 'payment', entityId: paymentId });
      return { entityId: paymentId };
    },
    load: findPayment,
  });
}

/** Takes a payment out of every report. Its split and its proof stay stored. */
export async function voidPayment(
  id: string,
  reason: string,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<PaymentRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'payment.void',
    input: { id, reason },
    run: async (tx) => {
      const found = isUuid(id) ? await findPayment(tx, id) : null;
      if (!found) return NOT_FOUND;
      const locked = await lockInvoice(tx, found.invoiceId);
      if ('ok' in locked) return locked;
      const [payment] = await tx.select().from(payments).where(eq(payments.id, found.id)).for('update');
      if (payment!.status === 'batal') return refusal('payment_void');
      if (!reason.trim()) return refusal('reason_required', 'reason');
      const now = new Date();
      await tx
        .update(payments)
        .set({ status: 'batal', voidReason: reason.trim(), voidedAt: now, updatedAt: now })
        .where(eq(payments.id, found.id));
      await touchInvoice(tx, locked.invoice);
      await writeAudit(tx, { actor, action: 'payment.void', entityType: 'payment', entityId: found.id, fields: ['status'] });
      return { entityId: found.id };
    },
    load: findPayment,
  });
}

/** Closes an issued invoice with everything that is still open, or opens it again with null. Never income. */
export async function writeOffInvoice(
  id: string,
  input: WriteOffInput | null,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<InvoiceRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'invoice.write_off',
    input: { id, writeOff: input, expectedRevision },
    run: async (tx) => {
      const locked = await lockInvoice(tx, id);
      if ('ok' in locked) return locked;
      const { invoice } = locked;
      if (invoice.status !== 'terbit') return refusal('invoice_not_issued');
      if (invoice.revision !== expectedRevision) return conflict(invoice.revision);
      let values: Pick<typeof invoice, 'writtenOffAmount' | 'writtenOffOn' | 'writeOffReason'>;
      if (input === null) {
        if (invoice.writtenOffAmount === 0) return refusal('not_written_off');
        values = { writtenOffAmount: 0, writtenOffOn: null, writeOffReason: null };
      } else {
        const reason = input.reason.trim();
        if (!reason) return refusal('reason_required', 'reason');
        if (input.writtenOffOn > todayJakarta()) return refusal('future_date', 'writtenOffOn');
        if (invoice.writtenOffAmount > 0) return refusal('already_written_off');
        const { remaining } = (await findInvoice(tx, invoice.id))!;
        if (remaining <= 0) return refusal('nothing_remaining');
        values = { writtenOffAmount: remaining, writtenOffOn: input.writtenOffOn, writeOffReason: reason };
      }
      await tx
        .update(invoices)
        .set({ ...values, revision: invoice.revision + 1, updatedAt: new Date() })
        .where(eq(invoices.id, invoice.id));
      const action = input === null ? 'invoice.undo_write_off' : 'invoice.write_off';
      await writeAudit(tx, { actor, action, entityType: 'invoice', entityId: invoice.id, fields: ['writtenOffAmount'] });
      return { entityId: invoice.id };
    },
    load: findInvoice,
  });
}
