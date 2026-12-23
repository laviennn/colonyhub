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

/** The texts around a request for a quote. `{email}` is the official address of colonyhub. */
export type TestimonialCopy = {
  preparedFor: string;
  title: string;
  intro: string;
  project: string;
  sentOn: string;
  until: string;
  usageHeading: string;
  usage: string[];
  quote: { label: string; hint: string; term: string; tooShort: string; tooLong: string };
  role: { label: string; hint: string; term: string; tooLong: string };
  consent: { label: string; hint: string; term: string; error: string };
  form: FormCopy;
};

export const TESTIMONIAL_COPY: Record<ClientLocale, TestimonialCopy> = {
  en: {
    preparedFor: 'For',
    title: 'What was it like to work with us?',
    intro: 'If you like, write a few honest sentences in your own words. You are free to say no.',
    project: 'Project',
    sentOn: 'Sent on',
    until: 'You can answer until',
    usageHeading: 'What we do with it',
    usage: [
      'Your quote can appear on colonyhub.id, on the pages of the services it is about and on the page of this project.',
      'We show your name and your role with it. We never change your words. A translation is always labelled as one.',
      'You can take it back at any time with an email to {email}. We then remove it from the site.',
    ],
    quote: {
      label: 'Your quote',
      hint: 'Between 20 and 600 characters.',
      term: 'Your quote',
      tooShort: 'Write at least 20 characters.',
      tooLong: 'Your quote has {length} characters. It can have up to 600.',
    },
    role: {
      label: 'Your role (optional)',
      hint: 'For example: Director. It is shown next to your name.',
      term: 'Your role',
      tooLong: 'This is too long. Use no more than 120 characters.',
    },
    consent: {
      label: 'colonyhub may show this quote with my name and role on colonyhub.id.',
      hint: 'You can withdraw this at any time with an email to {email}.',
      term: 'Your consent',
      error: 'We can only take your quote with your consent. If you do not want it shown, choose No, thank you.',
    },
    form: {
      ...en,
      intro: 'Choose an answer. You can check everything once more before you send it.',
      legend: 'Would you like to give a quote?',
      choices: {
        setuju: { label: 'Yes, I will write one', hint: 'I write it myself and decide what it says.' },
        revisi: en.choices.revisi,
        tolak: { label: 'No, thank you', hint: 'That is fine. Nothing is shown on the site.' },
      },
      nameHint: 'We keep it with your answer. With a quote it is also shown on the site.',
      errors: { ...en.errors, choice: 'Choose one of the two answers.' },
      meaning: {
        ...en.meaning,
        setuju:
          'By sending this you allow colonyhub to show this quote with your name and role on colonyhub.id. We record your answer and the time. You can take it back at any time by email.',
        tolak: 'You do not give a quote. We receive your message and record your name, your answer and the time.',
      },
      send: { ...en.send, setuju: 'Send my quote', tolak: 'Send my answer' },
      failures: {
        ...en.failures,
        closed:
          'This request can no longer be answered here. It was withdrawn, or the last day to answer has passed. Your answer was not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
      },
      inDoubt: {
        ...en.inDoubt,
        closed:
          'This request can no longer be answered here. It was withdrawn, or the last day to answer has passed. We cannot tell whether the answer you sent before has arrived. Contact us and we will check. What you typed is still here, so you can send it along.',
      },
      notices: {
        ...en.notices,
        other:
          'This request had already been answered, so what you just sent was not recorded. Below is the answer we have. If it is not right, contact us.',
      },
      results: {
        ...en.results,
        setuju: {
          heading: 'We have your quote',
          by: 'Written by',
          after: 'Thank you. It may appear on our site. To take it back, send us an email and we remove it.',
        },
        tolak: { heading: 'You chose not to give a quote', by: 'Answered by', after: 'Thank you for letting us know.' },
      },
      noScript:
        'The form needs JavaScript, which is turned off in this browser. If you would like to give a quote, send it to us by email.',
    },
  },
  id: {
    preparedFor: 'Untuk',
    title: 'Bagaimana rasanya bekerja sama dengan kami?',
    intro: 'Bila berkenan, tulis beberapa kalimat jujur dengan kata-kata Anda sendiri. Anda bebas menolak.',
    project: 'Proyek',
    sentOn: 'Dikirim',
    until: 'Bisa dijawab sampai',
    usageHeading: 'Untuk apa kutipan ini',
    usage: [
      'Kutipan Anda bisa tampil di colonyhub.id, di halaman layanan yang terkait dan di halaman karya proyek ini.',
      'Nama dan jabatan Anda ikut ditampilkan. Kata-kata Anda tidak pernah kami ubah. Terjemahan selalu diberi label.',
      'Anda bisa menariknya kapan saja lewat email ke {email}. Setelah itu kami hapus dari situs.',
    ],
    quote: {
      label: 'Kutipan Anda',
      hint: 'Antara 20 dan 600 karakter.',
      term: 'Kutipan Anda',
      tooShort: 'Tulis paling sedikit 20 karakter.',
      tooLong: 'Kutipan Anda {length} karakter. Paling banyak 600.',
    },
    role: {
      label: 'Jabatan Anda (boleh dikosongkan)',
      hint: 'Misalnya: Direktur. Tampil di samping nama Anda.',
      term: 'Jabatan Anda',
      tooLong: 'Ini terlalu panjang. Paling banyak 120 karakter.',
    },
    consent: {
      label: 'colonyhub boleh menampilkan kutipan ini beserta nama dan jabatan saya di colonyhub.id.',
      hint: 'Persetujuan ini bisa ditarik kapan saja lewat email ke {email}.',
      term: 'Persetujuan Anda',
      error: 'Kutipan hanya bisa kami terima dengan persetujuan Anda. Kalau tidak ingin ditampilkan, pilih Tidak, terima kasih.',
    },
    form: {
      ...id,
      intro: 'Pilih jawaban. Semuanya bisa diperiksa sekali lagi sebelum dikirim.',
      legend: 'Bersedia memberi kutipan?',
      choices: {
        setuju: { label: 'Ya, saya tulis', hint: 'Saya menulisnya sendiri dan menentukan isinya.' },
        revisi: id.choices.revisi,
        tolak: { label: 'Tidak, terima kasih', hint: 'Tidak apa-apa. Tidak ada yang tampil di situs.' },
      },
      nameHint: 'Kami simpan bersama jawaban Anda. Kalau ada kutipan, nama ini juga tampil di situs.',
      errors: { ...id.errors, choice: 'Pilih salah satu dari dua jawaban.' },
      meaning: {
        ...id.meaning,
        setuju:
          'Dengan mengirim ini, Anda mengizinkan colonyhub menampilkan kutipan ini beserta nama dan jabatan Anda di colonyhub.id. Kami mencatat jawaban dan waktunya. Anda bisa menariknya kapan saja lewat email.',
        tolak: 'Anda tidak memberi kutipan. Kami menerima pesan Anda dan mencatat nama, jawaban, dan waktunya.',
      },
      send: { ...id.send, setuju: 'Kirim kutipan saya', tolak: 'Kirim jawaban saya' },
      failures: {
        ...id.failures,
        closed:
          'Permintaan ini sudah tidak bisa dijawab di sini. Tautannya ditutup, atau waktu menjawabnya habis. Jawaban Anda tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
      },
      inDoubt: {
        ...id.inDoubt,
        closed:
          'Permintaan ini sudah tidak bisa dijawab di sini. Tautannya ditutup, atau waktu menjawabnya habis. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Hubungi kami supaya kami periksa. Tulisan Anda masih ada di sini, jadi bisa ikut dikirim.',
      },
      notices: {
        ...id.notices,
        other:
          'Permintaan ini sudah dijawab sebelumnya, jadi yang baru saja Anda kirim tidak tercatat. Di bawah ini jawaban yang ada pada kami. Kalau tidak sesuai, hubungi kami.',
      },
      results: {
        ...id.results,
        setuju: {
          heading: 'Kutipan Anda sudah kami terima',
          by: 'Ditulis oleh',
          after: 'Terima kasih. Kutipan ini bisa tampil di situs kami. Untuk menariknya, kirim email dan kami hapus.',
        },
        tolak: { heading: 'Anda memilih tidak memberi kutipan', by: 'Dijawab oleh', after: 'Terima kasih sudah memberi tahu kami.' },
      },
      noScript:
        'Formulir ini membutuhkan JavaScript, yang sedang mati di browser Anda. Kalau ingin memberi kutipan, kirim lewat email.',
    },
  },
};
