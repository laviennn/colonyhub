import type { ClientLocale } from './clients';
import { clientDate } from './client-dates';
import type { Period } from './common';

/** January 2027, in the language of the client. */
export const clientPeriod = (period: Period, locale: ClientLocale): string =>
  clientDate(`${period}-01`, locale).replace(/^\d+ /, '');

/** The words of a report, on paper and on the page that the client opens. */
export const REPORT_TEXT: Record<
  ClientLocale,
  Record<
    | 'title'
    | 'draft'
    | 'preparedFor'
    | 'project'
    | 'sharedOn'
    | 'until'
    | 'reading'
    | 'metrics'
    | 'metric'
    | 'previous'
    | 'source'
    | 'result'
    | 'cause'
    | 'nextSteps',
    string
  >
> = {
  en: {
    title: 'Report for',
    draft: 'Draft, not shared yet.',
    preparedFor: 'Prepared for',
    project: 'Project',
    sharedOn: 'Shared on',
    until: 'You can read it until',
    reading: 'About {minutes} min to read',
    metrics: 'The numbers',
    metric: 'What we measured',
    previous: 'Month before',
    source: 'Source',
    result: 'What happened',
    cause: 'Why it happened',
    nextSteps: 'What we do next',
  },
  id: {
    title: 'Laporan',
    draft: 'Draft, belum dibagikan.',
    preparedFor: 'Disiapkan untuk',
    project: 'Proyek',
    sharedOn: 'Dibagikan',
    until: 'Bisa dibaca sampai',
    reading: 'Sekitar {minutes} menit membaca',
    metrics: 'Angka bulan ini',
    metric: 'Yang diukur',
    previous: 'Bulan sebelumnya',
    source: 'Sumber',
    result: 'Hasil',
    cause: 'Penyebab',
    nextSteps: 'Langkah berikutnya',
  },
};
