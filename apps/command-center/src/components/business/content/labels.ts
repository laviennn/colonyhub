import type { ContentChannel, ContentFormat, ContentStatus } from '@colonyhub/content/business';

export const CHANNEL_LABELS: Record<ContentChannel, string> = {
  instagram: 'Instagram',
  tiktok: 'TikTok',
  youtube: 'YouTube',
  linkedin: 'LinkedIn',
  facebook: 'Facebook',
  x: 'X',
  blog: 'Blog',
  lainnya: 'Other channel',
};

export const FORMAT_LABELS: Record<ContentFormat, string> = {
  feed: 'Feed',
  story: 'Story',
  reels: 'Reels',
  video: 'Video',
  artikel: 'Article',
  lainnya: 'Other format',
};

export const CONTENT_STATUS_LABELS: Record<ContentStatus, string> = {
  ide: 'Idea',
  dikerjakan: 'In progress',
  menunggu_klien: 'Waiting for client',
  disetujui: 'Approved',
  dijadwalkan: 'Scheduled',
  tayang: 'Published',
  batal: 'Cancelled',
};

/** What the button says that moves content to a status. */
export const MOVE_LABELS: Partial<Record<ContentStatus, string>> = {
  ide: 'Move back to idea',
  dikerjakan: 'Start work',
  disetujui: 'Mark as approved',
  dijadwalkan: 'Mark as scheduled',
  tayang: 'Mark as published',
};
