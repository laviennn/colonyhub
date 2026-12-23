import { and, eq, inArray, sql, type SQL } from 'drizzle-orm';
import {
  FINANCE_MESSAGES,
  type FinanceRefusalCode,
  type IsoDate,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { invalid, lockEditableClient, NOT_FOUND, type ClientRecord } from './client-lock';
import type { BusinessTx, MutationFailure } from './runtime';
import { clientProjects, invoices, leads, projectMilestones } from './schema';

/** With `field` the form shows the message next to it. */
export function refusal(code: FinanceRefusalCode, field?: string): MutationFailure {
  const message = FINANCE_MESSAGES[code];
  return invalid(code, message, field === undefined ? undefined : { [field]: message });
}

/** Postgres gives a sum as text. A number that cannot hold it exactly must never reach a screen. */
export function exactNumber(value: unknown): number {
  const amount = Number(value);
  if (!Number.isSafeInteger(amount)) throw new RangeError('This amount does not fit in a number.');
  return amount;
}

/** For the value of a subquery or a sum. */
export const rupiah = (expression: SQL): SQL<number> => sql`${expression}`.mapWith(exactNumber);

/*
 * The next two are for a query on `invoices` under its own name. They are plain text, because Drizzle
 * leaves out table names when a query has one table, and then "id" inside the subquery is another one.
 */

/** What valid payments have settled, with `asOf` only those received by the end of that day. */
export function settledAmount(asOf?: IsoDate): SQL {
  const until = asOf === undefined ? sql`` : sql`and paid.received_on <= ${asOf}::date`;
  return sql`(
    select coalesce(sum(paid.cash_amount + paid.withheld_amount), 0) from payments paid
    where paid.invoice_id = invoices.id and paid.status = 'sah' ${until}
  )`;
}

/**
 * What is still open of an issued invoice, and 0 for any other. With `asOf` it is what was open at the end
 * of that day. The formula "Belum dibayar" is the sum of this, in the summary as well as in the list.
 */
export function openAmount(asOf?: IsoDate): SQL {
  const [isIssued, isWrittenOff] =
    asOf === undefined
      ? [sql`true`, sql`true`]
      : [sql`invoices.issue_on <= ${asOf}::date`, sql`invoices.written_off_on <= ${asOf}::date`];
  return sql`(case when invoices.status = 'terbit' and ${isIssued}
    then invoices.total - ${settledAmount(asOf)} - (case when ${isWrittenOff} then invoices.written_off_amount else 0 end)
    else 0 end)`;
}

/** The project and the lead that someone picked, or why they cannot go with this client. */
export async function findLinks(
  tx: BusinessTx,
  clientId: string,
  { projectId, leadId }: { projectId?: string | null; leadId?: string | null },
): Promise<{ project: typeof clientProjects.$inferSelect | null } | MutationFailure> {
  const [project] = projectId
    ? await tx
        .select()
        .from(clientProjects)
        .where(and(eq(clientProjects.id, projectId), eq(clientProjects.clientId, clientId)))
    : [];
  if (projectId && !project) return refusal('project_not_found', 'projectId');
  if (leadId) {
    const [lead] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, leadId), eq(leads.clientId, clientId)));
    if (!lead) return refusal('lead_not_found', 'leadId');
  }
  return { project: project ?? null };
}

export type LockedInvoice = { client: ClientRecord; invoice: typeof invoices.$inferSelect; milestoneIds: string[] };

/**
 * An invoice, locked after its client and after the milestone it bills. Whoever holds it is the only one
 * who adds, cancels or counts its payments.
 */
export async function lockInvoice(tx: BusinessTx, id: string): Promise<LockedInvoice | MutationFailure> {
  const [found] = isUuid(id) ? await tx.select({ clientId: invoices.clientId }).from(invoices).where(eq(invoices.id, id)) : [];
  if (!found) return NOT_FOUND;
  const client = await lockEditableClient(tx, found.clientId);
  if ('ok' in client) return client;
  const milestones = await tx
    .select({ id: projectMilestones.id })
    .from(projectMilestones)
    .where(eq(projectMilestones.invoiceId, id))
    .for('no key update');
  const [invoice] = await tx.select().from(invoices).where(eq(invoices.id, id)).for('update');
  return invoice ? { client, invoice, milestoneIds: milestones.map((row) => row.id) } : NOT_FOUND;
}

/** Makes the milestones of a cancelled invoice billable again. The caller holds them. */
export async function freeMilestones(tx: BusinessTx, milestoneIds: string[]): Promise<void> {
  if (milestoneIds.length === 0) return;
  await tx
    .update(projectMilestones)
    .set({ invoiceId: null, updatedAt: new Date() })
    .where(inArray(projectMilestones.id, milestoneIds));
}

export type PassthroughBalance = { clientId: string; clientName: string; balance: number };

/**
 * "Dana titipan" per client, by name: what clients paid to be passed on, minus what was spent of it.
 * Below 0 colonyhub has advanced the difference. Someone whose balance is 0 is in the list too.
 */
export async function passthroughBalances(
  tx: Pick<BusinessTx, 'execute'>,
  { asOf, clientId }: { asOf?: IsoDate; clientId?: string } = {},
): Promise<PassthroughBalance[]> {
  const until = (column: SQL) => (asOf === undefined ? sql`` : sql`and ${column} <= ${asOf}::date`);
  const { rows } = await tx.execute<{ id: string; name: string; balance: string }>(sql`
    select c.id, c.name, sum(moved.amount)::bigint as balance
    from (
      select i.client_id, a.cash_amount as amount
      from payment_allocations a
      join payments p on p.id = a.payment_id
      join invoice_lines l on l.id = a.invoice_line_id
      join invoices i on i.id = p.invoice_id
      where p.status = 'sah' and l.kind = 'titipan' ${until(sql`p.received_on`)}
      union all
      select e.client_id, -e.amount from expenses e
      where e.status = 'sah' and e.fund = 'titipan' ${until(sql`e.spent_on`)}
    ) moved
    join clients c on c.id = moved.client_id
    ${clientId === undefined ? sql`` : sql`where c.id = ${clientId}`}
    group by c.id, c.name
    order by lower(c.name), c.id`);
  return rows.map(({ id, name, balance }) => ({ clientId: id, clientName: name, balance: exactNumber(balance) }));
}
