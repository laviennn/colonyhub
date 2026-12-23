import type { ContentChannel, ContentFormat, ContentStatus } from '@colonyhub/content/business';

export const CHANNEL_LABELS: Record<ContentChannel, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  x: 'X',
  blog: 'Blog',
  lainnya: 'Kanal lain',
};

export const FORMAT_LABELS: Record<ContentFormat, string> = {
  feed: 'Feed',
  story: 'Story',
  reels: 'Reels',
  video: 'Video',
  artikel: 'Artikel',
  lainnya: 'Format lain',
};

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  ide: 'Ide',
  dikerjakan: 'Dikerjakan',
  menunggu_klien: 'Menunggu klien',
  disetujui: 'Disetujui',
  dijadwalkan: 'Dijadwalkan',
  tayang: 'Tayang',
  batal: 'Dibatalkan',
};

/** What the button says that moves content to a status. */
export const MOVE_LABELS: Partial<Record<ContentStatus, string>> = {
  ide: 'Kembalikan ke ide',
  dikerjakan: 'Kerjakan',
  disetujui: 'Tandai disetujui',
  dijadwalkan: 'Tandai dijadwalkan',
  tayang: 'Tandai tayang',
};
