import type { WorkKind, WorkStatus } from '@colonyhub/content/business';

export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  draft: 'Draft',
  review: 'Izin klien',
  published: 'Terbit',
  archived: 'Ditarik',
};

export const WORK_STATUS_BADGES: Record<WorkStatus, string> = {
  draft: '',
  review: 'cc-badge--review',
  published: 'cc-badge--published',
  archived: 'cc-badge--archived',
};

export const WORK_KIND_LABELS: Record<WorkKind, string> = {
  client: 'Klien',
  internal: 'Internal colonyhub',
  concept: 'Konsep',
};
