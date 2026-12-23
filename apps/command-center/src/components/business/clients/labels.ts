import type {
  ClientKind,
  ClientStage,
  LeadChannel,
  LeadStage,
  RenewalKind,
  RenewalPayer,
  RenewalStatus,
} from '@colonyhub/content/business';

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  baru: 'New',
  dihubungi: 'Contacted',
  konsultasi: 'Consultation',
  proposal: 'Proposal',
  menang: 'Won',
  kalah: 'Lost',
};

export const CLIENT_STAGE_LABELS: Record<ClientStage, string> = {
  prospek: 'Lead',
  klien: 'Client',
  arsip: 'Archive',
};

export const CLIENT_KIND_LABELS: Record<ClientKind, string> = {
  perusahaan: 'Company',
  perorangan: 'Individual',
};

export const CHANNEL_LABELS: Record<LeadChannel, string> = {
  whatsapp: 'WhatsApp',
  email: 'Email',
  telepon: 'Phone',
  pertemuan: 'Meeting',
  lainnya: 'Other',
};

export const RENEWAL_KIND_LABELS: Record<RenewalKind, string> = {
  domain: 'Domain',
  hosting: 'Hosting',
  lisensi: 'Licence',
  kontrak: 'Contract',
  lainnya: 'Other',
};

export const RENEWAL_PAYER_LABELS: Record<RenewalPayer, string> = {
  klien: 'Client',
  colonyhub: 'colonyhub',
};

export const RENEWAL_STATUS_LABELS: Record<RenewalStatus, string> = {
  aktif: 'Active',
  dihentikan: 'Stopped',
};
