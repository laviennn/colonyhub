import type { ClientLocale } from '@colonyhub/content/business';
import { REVIEW_COPY, type FormCopy } from './copy';

/** The texts around a portfolio page that waits for permission. */
export type PortfolioCopy = {
  eyebrow: string;
  intro: string;
  sentOn: string;
  until: string;
  waiting: string;
  toAnswer: string;
  toResult: string;
  sideHeading: string;
  otherLanguage: string;
  subject: string;
  nameLegend: string;
  nameTerm: string;
  nameError: string;
  showName: { label: string; hint: string };
  hideName: { label: string; hint: string };
  form: FormCopy;
};

const en = REVIEW_COPY.en.form;
const id = REVIEW_COPY.id.form;

export const PORTFOLIO_COPY: Record<ClientLocale, PortfolioCopy> = {
  en: {
    eyebrow: 'Your permission to show this work',
    intro:
      'We would like to publish this page on colonyhub.id, in English and Indonesian. Nothing is public until you agree, and only what you see here will be.',
    sentOn: 'Sent on',
    until: 'You can answer until',
    waiting: 'This page is waiting for your permission.',
    toAnswer: 'Go to your answer',
    toResult: 'See the answer',
    sideHeading: 'Your decision',
    otherLanguage: 'The same page in Indonesian',
    subject: 'Page',
    nameLegend: 'May we show the name of your company?',
    nameTerm: 'Name of your company',
    nameError: 'Choose whether the name may be shown.',
    showName: { label: 'Yes, show the name', hint: 'The page says that this work was for {client}.' },
    hideName: { label: 'No, leave the name out', hint: 'The page is published without the name of your company.' },
    form: {
      ...en,
      legend: 'May we publish this page?',
      choices: {
        setuju: { label: 'Allow it', hint: 'You may publish this page as I see it here.' },
        revisi: { label: 'Ask for changes', hint: 'Something needs to be different first.' },
        tolak: { label: 'Do not publish it', hint: 'I do not want this work to be shown.' },
      },
      meaning: {
        setuju:
          'By sending this you allow colonyhub to publish this page with these texts and images on colonyhub.id. We record your name, your answer and the time. You can withdraw your permission at any time by contacting us, and we then take the page off the site.',
        revisi:
          'You are not giving permission yet. We receive your message and record your name, your answer and the time. When the changes are made, you get a new link.',
        tolak: 'You do not give permission, so we do not publish this page. We record your name, your answer and the time.',
      },
      send: { setuju: 'Allow this page', revisi: 'Send my request', tolak: 'Do not publish it' },
      failures: {
        ...en.failures,
        closed:
          'This page can no longer be answered here. It was changed or withdrawn, or the last day to answer has passed. Your answer was not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
      },
      inDoubt: {
        ...en.inDoubt,
        closed:
          'This page can no longer be answered here. It was changed or withdrawn, or the last day to answer has passed. We cannot tell whether the answer you sent before has arrived. Contact us and we will check. What you typed is still here, so you can send it along.',
      },
      notices: {
        ...en.notices,
        other:
          'This page had already been answered, so what you just sent was not recorded. Below is the answer we have. If it is not right, contact us.',
      },
      results: {
        setuju: {
          heading: 'You gave permission',
          by: 'Allowed by',
          after: 'Thank you. To withdraw your permission later, contact us and we take the page off the site.',
        },
        revisi: en.results.revisi,
        tolak: { heading: 'This page will not be published', by: 'Decided by', after: 'Thank you for letting us know.' },
      },
      noScript:
        'The form needs JavaScript, which is turned off in this browser. You can read the whole page without it. To answer, send us your decision on WhatsApp or by email.',
    },
  },
  id: {
    eyebrow: 'Izin untuk menampilkan karya ini',
    intro:
      'Kami ingin menerbitkan halaman ini di colonyhub.id, dalam bahasa Indonesia dan Inggris. Tidak ada yang tampil sebelum Anda mengizinkan, dan yang tampil hanya isi yang Anda lihat di sini.',
    sentOn: 'Dikirim',
    until: 'Bisa dijawab sampai',
    waiting: 'Halaman ini menunggu izin Anda.',
    toAnswer: 'Ke bagian jawaban',
    toResult: 'Lihat jawabannya',
    sideHeading: 'Keputusan Anda',
    otherLanguage: 'Halaman yang sama dalam bahasa Inggris',
    subject: 'Halaman',
    nameLegend: 'Bolehkah nama perusahaan Anda ditampilkan?',
    nameTerm: 'Nama perusahaan',
    nameError: 'Pilih apakah namanya boleh ditampilkan.',
    showName: { label: 'Boleh, tampilkan namanya', hint: 'Halaman ini menyebut bahwa karya ini untuk {client}.' },
    hideName: { label: 'Jangan, samarkan namanya', hint: 'Halaman ini terbit tanpa nama perusahaan Anda.' },
    form: {
      ...id,
      legend: 'Bolehkah halaman ini diterbitkan?',
      choices: {
        setuju: { label: 'Izinkan', hint: 'Halaman ini boleh terbit seperti yang saya lihat di sini.' },
        revisi: { label: 'Minta revisi', hint: 'Ada yang perlu diubah dulu.' },
        tolak: { label: 'Jangan terbitkan', hint: 'Saya tidak ingin karya ini ditampilkan.' },
      },
      meaning: {
        setuju:
          'Dengan mengirim ini, Anda mengizinkan colonyhub menerbitkan halaman ini dengan teks dan gambar tersebut di colonyhub.id. Kami mencatat nama, jawaban, dan waktunya. Izin ini bisa ditarik kapan saja dengan menghubungi kami, lalu halamannya kami turunkan.',
        revisi:
          'Anda belum memberi izin. Kami menerima pesan Anda dan mencatat nama, jawaban, dan waktunya. Setelah revisinya jadi, Anda mendapat tautan baru.',
        tolak: 'Anda tidak memberi izin, jadi halaman ini tidak kami terbitkan. Kami mencatat nama, jawaban, dan waktunya.',
      },
      send: { setuju: 'Izinkan halaman ini', revisi: 'Kirim permintaan revisi', tolak: 'Jangan terbitkan' },
      failures: {
        ...id.failures,
        closed:
          'Halaman ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau waktu menjawabnya habis. Jawaban Anda tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
      },
      inDoubt: {
        ...id.inDoubt,
        closed:
          'Halaman ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau waktu menjawabnya habis. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Hubungi kami supaya kami periksa. Tulisan Anda masih ada di sini, jadi bisa ikut dikirim.',
      },
      notices: {
        ...id.notices,
        other:
          'Halaman ini sudah dijawab sebelumnya, jadi yang baru saja Anda kirim tidak tercatat. Di bawah ini jawaban yang ada pada kami. Kalau tidak sesuai, hubungi kami.',
      },
      results: {
        setuju: {
          heading: 'Anda sudah memberi izin',
          by: 'Diizinkan oleh',
          after: 'Terima kasih. Kalau nanti ingin menarik izin ini, hubungi kami dan halamannya kami turunkan.',
        },
        revisi: id.results.revisi,
        tolak: { heading: 'Halaman ini tidak akan diterbitkan', by: 'Diputuskan oleh', after: 'Terima kasih sudah memberi tahu kami.' },
      },
      noScript:
        'Formulir ini membutuhkan JavaScript, yang sedang mati di browser Anda. Seluruh halaman tetap bisa dibaca. Untuk menjawab, kirim keputusan Anda lewat WhatsApp atau email.',
    },
  },
};
