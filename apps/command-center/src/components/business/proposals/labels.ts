import type { Model, ProposalStatus, ReviewDecision, ReviewState } from '@colonyhub/content/business';

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draft',
  terkirim: 'Terkirim',
  disetujui: 'Disetujui',
  ditolak: 'Ditolak',
  revisi: 'Minta revisi',
  kedaluwarsa: 'Kedaluwarsa',
  dibatalkan: 'Dibatalkan',
};

export const MODEL_LABELS: Record<Model, string> = {
  seed: 'Seed',
  grow: 'Grow',
  scale: 'Scale',
};

export const LINK_STATE_LABELS: Record<ReviewState, string> = {
  aktif: 'Menunggu jawaban',
  diputuskan: 'Sudah dijawab',
  kedaluwarsa: 'Tautan kedaluwarsa',
  dicabut: 'Tautan ditutup',
};

export const DECISION_LABELS: Record<ReviewDecision, string> = {
  setuju: 'Disetujui',
  revisi: 'Minta revisi',
  tolak: 'Ditolak',
};

export const KIND_LABELS = { jasa: 'Jasa', titipan: 'Titipan' } as const;
export const BILLING_LABELS = { sekali: 'Sekali bayar', bulanan: 'Bulanan' } as const;
