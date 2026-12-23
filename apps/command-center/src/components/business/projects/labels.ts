import type {
  BillWhen,
  CycleStatus,
  DeliverableStatus,
  MilestoneStatus,
  ProjectStage,
  ProjectStatus,
  TeamLoadState,
} from '@colonyhub/content/business';

export const STAGE_LABELS: Record<ProjectStage, string> = {
  discover: 'Discover',
  define: 'Define',
  create: 'Create',
  improve: 'Improve',
};

export const PROJECT_STATUS_LABELS: Record<ProjectStatus, string> = {
  berjalan: 'Running',
  jeda: 'Paused',
  selesai: 'Finished',
  batal: 'Cancelled',
};

export const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  belum: 'Not started',
  dikerjakan: 'In progress',
  review: 'Waiting for client',
  selesai: 'Finished',
};

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = { belum: 'Unfinished', selesai: 'Finished' };

export const BILL_WHEN_LABELS: Record<BillWhen, string> = {
  selesai: 'After the milestone is finished',
  tanggal: 'On its date',
};

export const CYCLE_STATUS_LABELS: Record<CycleStatus, string> = { berjalan: 'Running', selesai: 'Finished' };

export const LOAD_LABELS: Record<TeamLoadState, string> = {
  longgar: 'has room',
  penuh: 'full',
  berlebih: 'overloaded',
};
