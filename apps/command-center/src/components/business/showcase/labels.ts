import type { TestimonialStatus, WorkKind, WorkStatus } from '@colonyhub/content/business';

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

export const TESTIMONIAL_STATUS_LABELS: Record<TestimonialStatus, string> = {
  diminta: 'Menunggu klien',
  diterima: 'Siap terbit',
  terbit: 'Terbit',
  ditarik: 'Ditarik',
};

export const TESTIMONIAL_STATUS_BADGES: Record<TestimonialStatus, string> = {
  diminta: 'cc-badge--contacted',
  diterima: 'cc-badge--review',
  terbit: 'cc-badge--published',
  ditarik: 'cc-badge--archived',
};
