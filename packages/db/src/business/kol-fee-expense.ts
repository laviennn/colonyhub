import type { CampaignFund, IsoDate } from '@colonyhub/content/business';
import type { Actor, BusinessTx, MutationFailure } from './runtime';
import { socialRefusal } from './social-shared';

/** Without the name of the creator, so that anonymizing one leaves nothing behind in Finance. */
export const FEE_EXPENSE_DESCRIPTION = 'Honor KOL';

export type FeeExpense = {
  spentOn: IsoDate;
  categoryKey: 'kol';
  description: string;
  amount: number;
  fund: CampaignFund;
  clientId: string;
  projectId: string | null;
  proofFileId: string | null;
};

/**
 * Records the expense of a fee, with its proof attached, in the transaction that marks the fee as paid. The
 * caller holds the client. Finance is not connected yet, so every payment is refused with
 * `finance_not_connected` and nothing is stored.
 */
export async function recordFeeExpense(
  _tx: BusinessTx,
  _expense: FeeExpense,
  _actor: Actor,
): Promise<{ entityId: string } | MutationFailure> {
  return socialRefusal('finance_not_connected');
}
