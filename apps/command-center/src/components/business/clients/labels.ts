import type { ClientKind, ClientLocale, ClientStage, LeadChannel, LeadStage } from '@colonyhub/content/business';

export const LEAD_STAGE_LABELS: Record<LeadStage, string> = {
  baru: 'Baru',
  dihubungi: 'Dihubungi',
  konsultasi: 'Konsultasi',
  proposal: 'Proposal',
  menang: 'Menang',
  kalah: 'Kalah',
};

export const CLIENT_STAGE_LABELS: Record<ClientStage, string> = {
  prospek: 'Prospek',
  klien: 'Klien',
  arsip: 'Arsip',
};

export const CLIENT_KIND_LABELS: Record<ClientKind, string> = {
  perusahaan: 'Perusahaan',
  perorangan: 'Perorangan',
};

export const LOCALE_LABELS: Record<ClientLocale, string> = {
  id: 'Indonesia',
  en: 'Inggris',
};

export const CHANNEL_LABELS: Record<LeadChannel, string> = {
  whatsapp: 'WhatsApp',
  email: 'Email',
  telepon: 'Telepon',
  pertemuan: 'Pertemuan',
  lainnya: 'Lainnya',
};
