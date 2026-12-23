import type { Locale } from './locales';

/** The words of the Work pages that belong to no single piece of work. */
export type WorkPageContent = {
  nav: string;
  seoTitle: string;
  seoDescription: string;
  title: string;
  lead: string;
  open: string;
  services: string;
  servicesHeading: string;
  allWork: string;
  ctaTitle: string;
};

export const WORK_PAGE: Record<Locale, WorkPageContent> = {
  en: {
    nav: 'Work',
    seoTitle: 'Our Work: Projects by colonyhub | colonyhub',
    seoDescription:
      'Projects by colonyhub across strategy, creative, web, growth, social and data. Each page explains the context, our role, the approach and the source of every outcome.',
    title: 'Work, with the thinking behind it.',
    lead: 'Each project explains where it started, what we did and why. Outcomes always come with their source, and client work is only here with the permission of the client.',
    open: 'Read about this work',
    services: 'Related services',
    servicesHeading: 'The units behind this work.',
    allWork: 'All work',
    ctaTitle: 'Have something similar in mind?',
  },
  id: {
    nav: 'Karya',
    seoTitle: 'Karya Kami: Proyek oleh colonyhub | colonyhub',
    seoDescription:
      'Proyek colonyhub di bidang strategi, kreatif, web, growth, social, dan data. Setiap halaman menjelaskan konteks, peran kami, pendekatan, dan sumber setiap hasil.',
    title: 'Karya, beserta alasan di baliknya.',
    lead: 'Setiap proyek menjelaskan titik awalnya, apa yang kami kerjakan, dan alasannya. Hasil selalu disertai sumber, dan karya untuk klien hanya tampil dengan izin klien.',
    open: 'Baca tentang karya ini',
    services: 'Layanan terkait',
    servicesHeading: 'Unit yang mengerjakannya.',
    allWork: 'Semua karya',
    ctaTitle: 'Punya kebutuhan serupa?',
  },
};
