import {
  formatRupiah,
  type CampaignStatus,
  type KolRate,
  type PlacementStatus,
  type PlatformAccount,
} from '@colonyhub/content/business';
import { formatDate } from '../shared';
import { CAMPAIGN_STATUS_LABELS, PLACEMENT_STATUS_LABELS, PLATFORM_LABELS } from './labels';
import { formatFollowers } from './rows';

const PLACEMENT_BADGES: Record<PlacementStatus, string> = {
  ditawarkan: '',
  disepakati: 'cc-badge--new',
  tayang: 'cc-badge--contacted',
  dibayar: 'cc-badge--published',
  batal: 'cc-badge--closed',
};
export const PlacementBadge = ({ status }: { status: PlacementStatus }) => (
  <span className={`cc-badge ${PLACEMENT_BADGES[status]}`}>{PLACEMENT_STATUS_LABELS[status]}</span>
);

const CAMPAIGN_BADGES: Record<CampaignStatus, string> = {
  rencana: '',
  berjalan: 'cc-badge--new',
  selesai: 'cc-badge--published',
  batal: 'cc-badge--closed',
};
export const CampaignBadge = ({ status }: { status: CampaignStatus }) => (
  <span className={`cc-badge ${CAMPAIGN_BADGES[status]}`}>{CAMPAIGN_STATUS_LABELS[status]}</span>
);

/** "Instagram @nama" */
export const accountName = ({ platform, handle }: Pick<PlatformAccount, 'platform' | 'handle'>) =>
  `${PLATFORM_LABELS[platform]} @${handle}`;

/** A number of followers never stands without the day it was looked up. */
export function followersText({ followers, followersAsOf }: PlatformAccount): string {
  if (followers === null) return 'Followers not recorded yet';
  return `${formatFollowers(followers)}${followersAsOf ? ` · recorded ${formatDate(followersAsOf)}` : ''}`;
}

export const rateText = ({ amount, validFrom }: KolRate) => `${formatRupiah(amount)}, valid since ${formatDate(validFrom)}`;
export const feeText = (fee: number | null | undefined) => (fee == null ? 'Fee not filled in yet' : `Fee ${formatRupiah(fee)}`);
