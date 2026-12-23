import { eq, sql } from 'drizzle-orm';
import { writeAudit, type Actor, type BusinessTx, type MutationFailure } from './runtime';
import { kolPlacements } from './schema';
import { socialRefusal } from './social-shared';

/* What Finance has to know about an expense that paid the fee of a creator. */

/**
 * Puts a fee back to `tayang` because its expense is cancelled, in that transaction. The caller, Finance,
 * holds the client of the expense. It does nothing for an expense that paid no fee.
 */
export async function undoPlacementPayment(tx: BusinessTx, expenseId: string, actor: Actor): Promise<void> {
  const [undone] = await tx
    .update(kolPlacements)
    .set({ status: 'tayang', expenseId: null, revision: sql`${kolPlacements.revision} + 1`, updatedAt: new Date() })
    .where(eq(kolPlacements.expenseId, expenseId))
    .returning({ id: kolPlacements.id });
  if (!undone) return;
  await writeAudit(tx, { actor, action: 'kol_placement.unpay', entityType: 'kol_placement', entityId: undone.id, fields: ['status'] });
}

/** Null when Finance may correct this expense. The amount of a fee belongs to its placement. */
export async function refuseFeeExpenseChange(tx: BusinessTx, expenseId: string): Promise<MutationFailure | null> {
  const [linked] = await tx.select({ id: kolPlacements.id }).from(kolPlacements).where(eq(kolPlacements.expenseId, expenseId));
  return linked ? socialRefusal('linked_to_kol') : null;
}
