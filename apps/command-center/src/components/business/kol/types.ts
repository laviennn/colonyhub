import type { CampaignDetail, CampaignListItem, KolDetail, KolListItem, MoneyView } from '@colonyhub/db';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type KolAccess = {
  create: boolean;
  edit: boolean;
  /** Archives creators and removes their personal data. */
  delete: boolean;
  /** Rates, fees and budgets. Without it they are not in the data at all. */
  money: boolean;
  /** Paying a fee records an expense. */
  pay: boolean;
};

export type KolItem = MoneyView<WithoutTimestamps<KolListItem>>;
export type KolView = MoneyView<WithoutTimestamps<KolDetail>>;
export type KolRecordView = KolView['kol'];
export type CampaignItem = MoneyView<WithoutTimestamps<CampaignListItem>>;
export type CampaignView = MoneyView<WithoutTimestamps<CampaignDetail>>;
export type CampaignRecordView = CampaignView['campaign'];
export type PlacementView = CampaignView['placements']['items'][number];
