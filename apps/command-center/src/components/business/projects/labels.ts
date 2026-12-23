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
  berjalan: 'Berjalan',
  jeda: 'Jeda',
  selesai: 'Selesai',
  batal: 'Dibatalkan',
};

export const DELIVERABLE_STATUS_LABELS: Record<DeliverableStatus, string> = {
  belum: 'Belum mulai',
  dikerjakan: 'Dikerjakan',
  review: 'Menunggu klien',
  selesai: 'Selesai',
};

export const MILESTONE_STATUS_LABELS: Record<MilestoneStatus, string> = { belum: 'Belum selesai', selesai: 'Selesai' };

export const BILL_WHEN_LABELS: Record<BillWhen, string> = {
  selesai: 'Setelah milestone selesai',
  tanggal: 'Pada tanggalnya',
};

export const CYCLE_STATUS_LABELS: Record<CycleStatus, string> = { berjalan: 'Berjalan', selesai: 'Selesai' };

export const LOAD_LABELS: Record<TeamLoadState, string> = {
  longgar: 'longgar',
  penuh: 'penuh',
  berlebih: 'berlebih',
};
