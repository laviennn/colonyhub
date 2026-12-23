import type { CampaignFund, CampaignStatus, KolPlatform, KolStatus, PlacementStatus } from '@colonyhub/content/business';

export const PLATFORM_LABELS: Record<KolPlatform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  x: 'X',
  lainnya: 'Other',
};

export const KOL_STATUS_LABELS: Record<KolStatus, string> = { aktif: 'Active', arsip: 'Archived' };

export const FUND_LABELS: Record<CampaignFund, string> = {
  bisnis: 'colonyhub money',
  titipan: 'Client funds',
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  rencana: 'Planned',
  berjalan: 'Running',
  selesai: 'Finished',
  batal: 'Cancelled',
};

export const PLACEMENT_STATUS_LABELS: Record<PlacementStatus, string> = {
  ditawarkan: 'Offered',
  disepakati: 'Agreed',
  tayang: 'Published',
  dibayar: 'Paid',
  batal: 'Cancelled',
};
