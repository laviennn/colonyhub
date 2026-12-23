import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';
import type { BusinessTx } from './runtime';
import { contentItems, kolCampaigns, kolPlacements } from './schema';

/* What anonymizing a client does to its content and campaigns. The client is locked. */

const campaignsOf = (tx: BusinessTx, clientId: string) =>
  tx.select({ id: kolCampaigns.id }).from(kolCampaigns).where(eq(kolCampaigns.clientId, clientId));

/** Agreed work that a creator still has to do or to be paid for. Nothing could be paid afterwards. */
export async function hasOpenPlacement(tx: BusinessTx, clientId: string): Promise<boolean> {
  const isOpen = or(
    eq(kolPlacements.status, 'disepakati'),
    and(eq(kolPlacements.status, 'tayang'), gt(kolPlacements.agreedFee, 0)),
  );
  const [open] = await tx
    .select({ id: kolPlacements.id })
    .from(kolPlacements)
    .where(and(inArray(kolPlacements.campaignId, campaignsOf(tx, clientId)), isOpen))
    .limit(1);
  return open !== undefined;
}

export async function removeContentItems(tx: BusinessTx, clientId: string): Promise<string[]> {
  const removed = await tx.delete(contentItems).where(eq(contentItems.clientId, clientId)).returning({ id: contentItems.id });
  return removed.map(({ id }) => id);
}

/** The fees stay, because expenses are based on them. */
export async function clearCampaigns(tx: BusinessTx, clientId: string): Promise<string[]> {
  const cleared = await tx
    .update(kolCampaigns)
    .set({ name: 'Kampanye terhapus', brief: '', revision: sql`${kolCampaigns.revision} + 1`, updatedAt: new Date() })
    .where(eq(kolCampaigns.clientId, clientId))
    .returning({ id: kolCampaigns.id });
  // A post names the brand.
  const placements = await tx
    .update(kolPlacements)
    .set({ postUrl: null, revision: sql`${kolPlacements.revision} + 1`, updatedAt: new Date() })
    .where(inArray(kolPlacements.campaignId, campaignsOf(tx, clientId)))
    .returning({ id: kolPlacements.id });
  return [...cleared, ...placements].map(({ id }) => id);
}
