import type { Model, ProposalStatus, ReviewDecision, ReviewState } from '@colonyhub/content/business';

export const PROPOSAL_STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: 'Draft',
  terkirim: 'Sent',
  disetujui: 'Approved',
  ditolak: 'Declined',
  revisi: 'Changes requested',
  kedaluwarsa: 'Expired',
  dibatalkan: 'Cancelled',
};

export const MODEL_LABELS: Record<Model, string> = {
  seed: 'Seed',
  grow: 'Grow',
  scale: 'Scale',
};

export const LINK_STATE_LABELS: Record<ReviewState, string> = {
  aktif: 'Waiting for an answer',
  diputuskan: 'Answered',
  kedaluwarsa: 'Link expired',
  dicabut: 'Link closed',
};

export const DECISION_LABELS: Record<ReviewDecision, string> = {
  setuju: 'Approved',
  revisi: 'Changes requested',
  tolak: 'Declined',
};

export const KIND_LABELS = { jasa: 'Service', titipan: 'Pass-through' } as const;
export const BILLING_LABELS = { sekali: 'One-time', bulanan: 'Monthly' } as const;
