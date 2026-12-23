import type { TestimonialStatus, WorkKind, WorkStatus } from '@colonyhub/content/business';

export const WORK_STATUS_LABELS: Record<WorkStatus, string> = {
  draft: 'Draft',
  review: 'Client permission',
  published: 'Published',
  archived: 'Taken off',
};

export const WORK_STATUS_BADGES: Record<WorkStatus, string> = {
  draft: '',
  review: 'cc-badge--review',
  published: 'cc-badge--published',
  archived: 'cc-badge--archived',
};

export const WORK_KIND_LABELS: Record<WorkKind, string> = {
  client: 'Client',
  internal: 'colonyhub internal',
  concept: 'Concept',
};

export const TESTIMONIAL_STATUS_LABELS: Record<TestimonialStatus, string> = {
  diminta: 'Waiting for client',
  diterima: 'Ready to publish',
  terbit: 'Published',
  ditarik: 'Taken off',
};

export const TESTIMONIAL_STATUS_BADGES: Record<TestimonialStatus, string> = {
  diminta: 'cc-badge--contacted',
  diterima: 'cc-badge--review',
  terbit: 'cc-badge--published',
  ditarik: 'cc-badge--archived',
};
