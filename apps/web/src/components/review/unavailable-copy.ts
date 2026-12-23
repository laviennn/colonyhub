import type { ClientLocale } from '@colonyhub/content/business';

/** For the error page, which runs in the browser: on its own, so that no other text comes along. */
export const UNAVAILABLE_COPY: Record<ClientLocale, { heading: string; body: string; retry: string }> = {
  en: {
    heading: 'We cannot show this document right now',
    body: 'The problem is on our side. Try again in a few minutes, or contact us.',
    retry: 'Try again',
  },
  id: {
    heading: 'Dokumen ini belum bisa ditampilkan',
    body: 'Masalahnya ada di pihak kami. Coba lagi beberapa menit lagi, atau hubungi kami.',
    retry: 'Coba lagi',
  },
};
