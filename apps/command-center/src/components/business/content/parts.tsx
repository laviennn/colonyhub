import type { ContentStatus } from '@colonyhub/content/business';
import { CHANNEL_LABELS, CONTENT_STATUS_LABELS, FORMAT_LABELS } from './labels';
import type { ContentItem } from './types';

const STATUS_BADGES: Record<ContentStatus, string> = {
  ide: '',
  dikerjakan: 'cc-badge--new',
  menunggu_klien: 'cc-badge--contacted',
  disetujui: 'cc-badge--published',
  dijadwalkan: 'cc-badge--published',
  tayang: 'cc-badge--published',
  batal: 'cc-badge--closed',
};

export const RESEND = 'Needs to be sent again';

export const placeOf = ({ channel, format }: Pick<ContentItem, 'channel' | 'format'>) =>
  `${CHANNEL_LABELS[channel]}, ${FORMAT_LABELS[format]}`;

export const ContentStatusBadge = ({ item: { status, needsResend } }: { item: ContentItem }) => (
  <>
    <span className={`cc-badge ${STATUS_BADGES[status]}`}>{CONTENT_STATUS_LABELS[status]}</span>
    {needsResend ? <span className="cc-due--late">{RESEND}</span> : null}
  </>
);
