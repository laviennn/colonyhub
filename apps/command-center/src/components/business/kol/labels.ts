import type { CampaignFund, CampaignStatus, KolPlatform, KolStatus, PlacementStatus } from '@colonyhub/content/business';

export const PLATFORM_LABELS: Record<KolPlatform, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  x: 'X',
  lainnya: 'Lainnya',
};

export const KOL_STATUS_LABELS: Record<KolStatus, string> = { aktif: 'Aktif', arsip: 'Diarsipkan' };

export const FUND_LABELS: Record<CampaignFund, string> = {
  bisnis: 'Uang colonyhub',
  titipan: 'Dana titipan klien',
};

export const CAMPAIGN_STATUS_LABELS: Record<CampaignStatus, string> = {
  rencana: 'Rencana',
  berjalan: 'Berjalan',
  selesai: 'Selesai',
  batal: 'Dibatalkan',
};

export const PLACEMENT_STATUS_LABELS: Record<PlacementStatus, string> = {
  ditawarkan: 'Ditawarkan',
  disepakati: 'Disepakati',
  tayang: 'Tayang',
  dibayar: 'Dibayar',
  batal: 'Dibatalkan',
};
