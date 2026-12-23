import type { ClientLocale } from './clients';
import type { WorkKind } from './showcase';

/*
 * The fixed words of a portfolio page, for the site and for the page on which the client permits it, so
 * that the client reads what everyone will read.
 */

export type WorkWords = {
  kinds: Record<WorkKind, string>;
  /** Said on the page of work that no client asked for. */
  kindNote: Record<Exclude<WorkKind, 'client'>, string>;
  client: string;
  year: string;
  units: string;
  challenge: string;
  execution: string;
  approach: string;
  gallery: string;
  outcomes: string;
  source: string;
};

export const WORK_TEXT: Record<ClientLocale, WorkWords> = {
  en: {
    kinds: { client: 'Client work', internal: 'colonyhub project', concept: 'Concept' },
    kindNote: {
      internal: 'We made this for colonyhub itself, not for a client.',
      concept: 'This is a concept we made on our own. No client asked for it and it is not in use.',
    },
    client: 'Client',
    year: 'Year',
    units: 'Units',
    challenge: 'Context',
    execution: 'Role and scope',
    approach: 'Approach',
    gallery: 'The work',
    outcomes: 'Outcomes',
    source: 'Source',
  },
  id: {
    kinds: { client: 'Karya untuk klien', internal: 'Proyek colonyhub', concept: 'Konsep' },
    kindNote: {
      internal: 'Karya ini kami buat untuk colonyhub sendiri, bukan untuk klien.',
      concept: 'Ini konsep yang kami buat atas inisiatif sendiri. Tidak ada klien yang memesannya, dan belum dipakai.',
    },
    client: 'Klien',
    year: 'Tahun',
    units: 'Unit',
    challenge: 'Konteks',
    execution: 'Peran dan cakupan',
    approach: 'Pendekatan',
    gallery: 'Hasil kerja',
    outcomes: 'Hasil',
    source: 'Sumber',
  },
};
