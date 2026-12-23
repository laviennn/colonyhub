import type { ClientLocale, ReviewDecision } from '@colonyhub/content/business';

/* Every text of the pages that clients open with a link. Each language is written on its own. */

export type FormCopy = {
  heading: string;
  intro: string;
  legend: string;
  choices: Record<ReviewDecision, { label: string; hint: string }>;
  name: string;
  nameHint: string;
  note: Record<ReviewDecision, string>;
  noteHint: string;
  check: string;
  /** `{count}` is how many fields are named. */
  errorSummary: { one: string; many: string };
  errors: {
    choice: string;
    name: string;
    nameTooLong: string;
    note: Record<Exclude<ReviewDecision, 'setuju'>, string>;
    /** `{length}` is how many characters there are. */
    noteTooLong: string;
    unreadable: string;
  };
  confirmHeading: string;
  confirmTerms: { answer: string; name: string; note: string };
  /** `{parts}` in the first one is the list of what the proposal has. */
  meaning: Record<ReviewDecision, string>;
  send: Record<ReviewDecision, string>;
  sending: string;
  back: string;
  failures: {
    unknown: string;
    closed: string;
    /** `{minutes}` is how long to wait. */
    limited: string;
    refused: string;
  };
  /**
   * The same failures after an attempt whose fate is not known. These never say that nothing was recorded:
   * the page would deny an answer that colonyhub may have.
   */
  inDoubt: { note: string; closed: string; limited: string; refused: string };
  notices: { sent: string; repeated: string; other: string };
  unsent: string;
  results: Record<ReviewDecision, { heading: string; by: string; after: string }>;
  resultNote: string;
  fallback: string;
  contactLink: string;
  noScript: string;
};

export type ReviewCopy = {
  metaTitle: string;
  skip: string;
  proposal: {
    preparedFor: string;
    number: string;
    version: string;
    sentOn: string;
    validUntil: string;
    /** After the date, because the day counts in Jakarta. */
    endOfDay: string;
    waiting: string;
    toAnswer: string;
    toResult: string;
    totalsHeading: string;
    totalOnce: string;
    totalMonthly: string;
    /** `{amount}` is the part of a total that is passed on. */
    ofWhichPassthrough: string;
    summary: string;
    scope: string;
    exclusions: string;
    exclusionsIntro: string;
    price: string;
    currency: string;
    twoKinds: string;
    once: string;
    monthly: string;
    passthrough: string;
    passthroughMeaning: string;
    installments: string;
    installmentsIntro: string;
    /** `{milestone}` is what has to be finished first. */
    afterMilestone: string;
    milestones: string;
    noDate: string;
    monthlyTerms: string;
    startsOn: string;
    duration: string;
    invoiceDay: string;
    /** `{day}` is a day of the month. */
    everyMonth: string;
    shortMonths: string;
    assumptions: string;
  };
  /** What an approval covers, for the parts that the proposal has. */
  parts: Record<'summary' | 'scope' | 'exclusions' | 'price' | 'payment' | 'milestones' | 'assumptions', string>;
  form: FormCopy;
  contact: { heading: string; body: string; privateLink: string };
};

const en: ReviewCopy = {
  metaTitle: 'A document from colonyhub',
  skip: 'Skip to the document',
  proposal: {
    preparedFor: 'Proposal for',
    number: 'Number',
    version: 'Version',
    sentOn: 'Sent on',
    validUntil: 'Valid until',
    endOfDay: 'end of the day in Jakarta',
    waiting: 'This proposal is waiting for your answer.',
    toAnswer: 'Go to your answer',
    toResult: 'See the answer',
    totalsHeading: 'What it costs',
    totalOnce: 'One-time total',
    totalMonthly: 'Total per month',
    ofWhichPassthrough: 'includes {amount} in pass-through costs',
    summary: 'In short',
    scope: 'What we will do',
    exclusions: 'What is not included',
    exclusionsIntro: 'If you need any of these, tell us and we will look at it separately.',
    price: 'Prices',
    currency: 'All amounts are in Indonesian rupiah (Rp). The dots separate thousands.',
    twoKinds: 'There are costs you pay once and costs you pay every month. The two totals are separate.',
    once: 'One-time costs',
    monthly: 'Monthly costs',
    passthrough: 'Pass-through cost',
    passthroughMeaning:
      'A pass-through cost is money we pass on to someone else for you, such as an advertising budget. It is already part of the total.',
    installments: 'When you pay the one-time costs',
    installmentsIntro: 'Together, these payments are the one-time total.',
    afterMilestone: 'When this is finished: {milestone}',
    milestones: 'Milestones',
    noDate: 'No fixed date',
    monthlyTerms: 'How the monthly costs work',
    startsOn: 'Starts',
    duration: 'How long',
    invoiceDay: 'Invoice date',
    everyMonth: 'Day {day} of every month',
    shortMonths: 'In a shorter month, the last day.',
    assumptions: 'What we are assuming',
  },
  parts: {
    summary: 'the summary',
    scope: 'the work',
    exclusions: 'what is not included',
    price: 'the prices',
    payment: 'the payment terms',
    milestones: 'the milestones',
    assumptions: 'what we are assuming',
  },
  form: {
    heading: 'Your answer',
    intro: 'Choose an answer and enter your name. You can check everything once more before you send it.',
    legend: 'What would you like to do?',
    choices: {
      setuju: { label: 'Approve', hint: 'I agree to this proposal as it is written here.' },
      revisi: { label: 'Ask for changes', hint: 'I would like something to be different first.' },
      tolak: { label: 'Decline', hint: 'I do not want to go ahead with this proposal.' },
    },
    name: 'Your name',
    nameHint: 'We keep it with your answer, so it is clear who decided.',
    note: {
      setuju: 'Message (optional)',
      revisi: 'What should change?',
      tolak: 'What is your reason?',
    },
    noteHint: 'One short sentence is enough.',
    check: 'Check my answer',
    errorSummary: {
      one: 'One thing is still missing or needs a correction.',
      many: '{count} things are still missing or need a correction.',
    },
    errors: {
      choice: 'Choose one of the three answers.',
      name: 'Enter your name.',
      nameTooLong: 'This name is too long. Use no more than 120 characters.',
      note: {
        revisi: 'Tell us what should change. One short sentence is enough.',
        tolak: 'Tell us your reason. One short sentence is enough.',
      },
      noteTooLong: 'Your message has {length} characters. It can have up to 2,000.',
      unreadable: 'We cannot store this text. It may contain hidden characters from another app. Please type it again.',
    },
    confirmHeading: 'Check your answer, then send it',
    confirmTerms: { answer: 'Your answer', name: 'Your name', note: 'Your message' },
    meaning: {
      setuju:
        'By sending this you approve everything in this version of the proposal as it is written on this page, including {parts}. We record your name, your answer and the time. You cannot change the answer on this page afterwards, but you can always contact us.',
      revisi:
        'You are not approving this proposal. We receive your message and record your name, your answer and the time. You cannot send a second answer through this link, but you can always contact us.',
      tolak:
        'You are declining this proposal. We receive your message and record your name, your answer and the time. You cannot send a second answer through this link, but you can always contact us.',
    },
    send: {
      setuju: 'Approve this proposal',
      revisi: 'Send my request',
      tolak: 'Decline this proposal',
    },
    sending: 'Sending…',
    back: 'Change my answer',
    failures: {
      unknown:
        'We could not confirm that your answer arrived. Check your internet connection, then press the button again. It is safe to repeat: an answer is only recorded once. If it keeps failing, open this link again to see whether there is an answer, or contact us.',
      closed:
        'This proposal can no longer be answered here. It was changed or withdrawn, or its last day has passed. Your answer was not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
      limited:
        'There were many attempts in a short time, so your answer was not sent yet. Wait about {minutes} min, then press the button again. What you typed is still here.',
      refused:
        'Your answer could not be sent from this page and was not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
    },
    inDoubt: {
      note:
        'We cannot tell whether the answer you sent before has arrived. You can send it again, open this link again to see whether there is an answer, or contact us.',
      closed:
        'This proposal can no longer be answered here. It was changed or withdrawn, or its last day has passed. We cannot tell whether the answer you sent before has arrived. Contact us and we will check. What you typed is still here, so you can send it along.',
      limited:
        'There were many attempts in a short time. We cannot tell whether the answer you sent before has arrived. Wait about {minutes} min and press the button again, open this link again to see whether there is an answer, or contact us. What you typed is still here.',
      refused:
        'This page cannot send your answer right now. We cannot tell whether the answer you sent before has arrived. Open this link again to see whether there is an answer, or contact us. What you typed is still here.',
    },
    notices: {
      sent: 'Your answer has arrived.',
      repeated: 'Your answer had already arrived. It is recorded once.',
      other:
        'This proposal had already been answered, so what you just sent was not recorded. Below is the answer we have. If it is not right, contact us.',
    },
    unsent: 'What you wrote, not recorded',
    results: {
      setuju: { heading: 'This proposal is approved', by: 'Approved by', after: 'Thank you. We will contact you about the next step.' },
      revisi: { heading: 'Changes were requested', by: 'Requested by', after: 'Thank you. We will read the message and get back to you.' },
      tolak: { heading: 'This proposal was declined', by: 'Declined by', after: 'Thank you for letting us know.' },
    },
    resultNote: 'Message',
    fallback: 'Is the form not working, or would you rather talk first?',
    contactLink: 'Contact us on WhatsApp or by email',
    noScript:
      'The form needs JavaScript, which is turned off in this browser. You can read the whole document without it. To answer, send us your decision and the proposal number on WhatsApp or by email.',
  },
  contact: {
    heading: 'Questions about this document?',
    body: 'Ask us before you decide. We are happy to go through it with you.',
    privateLink: 'This link is private. Anyone who has it can read the document and answer it, so share it with care.',
  },
};

const id: ReviewCopy = {
  metaTitle: 'Dokumen dari colonyhub',
  skip: 'Langsung ke dokumen',
  proposal: {
    preparedFor: 'Proposal untuk',
    number: 'Nomor',
    version: 'Versi',
    sentOn: 'Dikirim',
    validUntil: 'Berlaku sampai',
    endOfDay: 'pukul 24.00 WIB',
    waiting: 'Proposal ini menunggu jawaban Anda.',
    toAnswer: 'Ke bagian jawaban',
    toResult: 'Lihat jawabannya',
    totalsHeading: 'Biayanya',
    totalOnce: 'Total sekali bayar',
    totalMonthly: 'Total per bulan',
    ofWhichPassthrough: 'termasuk dana titipan {amount}',
    summary: 'Ringkasan',
    scope: 'Yang kami kerjakan',
    exclusions: 'Yang tidak termasuk',
    exclusionsIntro: 'Kalau Anda membutuhkan salah satunya, beri tahu kami supaya kami hitung terpisah.',
    price: 'Harga',
    currency: 'Semua harga dalam rupiah.',
    twoKinds: 'Ada biaya yang dibayar sekali dan ada yang dibayar setiap bulan. Kedua totalnya terpisah.',
    once: 'Biaya sekali bayar',
    monthly: 'Biaya bulanan',
    passthrough: 'Dana titipan',
    passthroughMeaning:
      'Dana titipan adalah uang yang kami teruskan ke pihak lain untuk keperluan Anda, misalnya anggaran iklan. Jumlahnya sudah masuk dalam total.',
    installments: 'Kapan biaya sekali bayar dibayarkan',
    installmentsIntro: 'Jumlah semua pembayaran ini sama dengan total sekali bayar.',
    afterMilestone: 'Setelah ini selesai: {milestone}',
    milestones: 'Tahapan pekerjaan',
    noDate: 'Tanpa tanggal pasti',
    monthlyTerms: 'Ketentuan biaya bulanan',
    startsOn: 'Mulai',
    duration: 'Lama',
    invoiceDay: 'Tanggal tagihan',
    everyMonth: 'Tanggal {day} setiap bulan',
    shortMonths: 'Di bulan yang lebih pendek, pada hari terakhirnya.',
    assumptions: 'Hal yang kami asumsikan',
  },
  parts: {
    summary: 'ringkasan',
    scope: 'cakupan pekerjaan',
    exclusions: 'hal yang tidak termasuk',
    price: 'harga',
    payment: 'ketentuan pembayaran',
    milestones: 'tahapan pekerjaan',
    assumptions: 'hal yang kami asumsikan',
  },
  form: {
    heading: 'Jawaban Anda',
    intro: 'Pilih jawaban dan isi nama Anda. Semuanya bisa diperiksa sekali lagi sebelum dikirim.',
    legend: 'Apa keputusan Anda?',
    choices: {
      setuju: { label: 'Setujui', hint: 'Saya setuju dengan isi proposal ini.' },
      revisi: { label: 'Minta revisi', hint: 'Ada yang ingin saya ubah dulu.' },
      tolak: { label: 'Tolak', hint: 'Saya tidak melanjutkan proposal ini.' },
    },
    name: 'Nama Anda',
    nameHint: 'Kami simpan bersama jawaban Anda, supaya jelas siapa yang memutuskan.',
    note: {
      setuju: 'Pesan (boleh dikosongkan)',
      revisi: 'Apa yang perlu diubah?',
      tolak: 'Apa alasannya?',
    },
    noteHint: 'Satu kalimat singkat sudah cukup.',
    check: 'Periksa jawaban saya',
    errorSummary: {
      one: 'Ada satu bagian yang belum diisi atau perlu diperbaiki.',
      many: 'Ada {count} bagian yang belum diisi atau perlu diperbaiki.',
    },
    errors: {
      choice: 'Pilih salah satu dari tiga jawaban.',
      name: 'Isi nama Anda.',
      nameTooLong: 'Nama ini terlalu panjang. Paling banyak 120 karakter.',
      note: {
        revisi: 'Tulis apa yang perlu diubah. Satu kalimat singkat sudah cukup.',
        tolak: 'Tulis alasannya. Satu kalimat singkat sudah cukup.',
      },
      noteTooLong: 'Pesan Anda {length} karakter. Paling banyak 2.000.',
      unreadable: 'Teks ini tidak bisa kami simpan. Mungkin ada karakter tersembunyi dari aplikasi lain. Coba ketik ulang.',
    },
    confirmHeading: 'Periksa jawaban Anda, lalu kirim',
    confirmTerms: { answer: 'Jawaban Anda', name: 'Nama Anda', note: 'Pesan Anda' },
    meaning: {
      setuju:
        'Dengan mengirim ini, Anda menyetujui seluruh isi versi proposal ini sesuai yang tertulis di halaman ini, termasuk {parts}. Kami mencatat nama, jawaban, dan waktunya. Setelah dikirim, jawaban tidak bisa diubah di halaman ini, tetapi Anda selalu bisa menghubungi kami.',
      revisi:
        'Anda belum menyetujui proposal ini. Kami menerima pesan Anda dan mencatat nama, jawaban, dan waktunya. Tautan ini hanya bisa dijawab sekali, tetapi Anda selalu bisa menghubungi kami.',
      tolak:
        'Anda menolak proposal ini. Kami menerima pesan Anda dan mencatat nama, jawaban, dan waktunya. Tautan ini hanya bisa dijawab sekali, tetapi Anda selalu bisa menghubungi kami.',
    },
    send: {
      setuju: 'Setujui proposal ini',
      revisi: 'Kirim permintaan revisi',
      tolak: 'Tolak proposal ini',
    },
    sending: 'Mengirim…',
    back: 'Ubah jawaban',
    failures: {
      unknown:
        'Kami belum bisa memastikan jawaban Anda sudah masuk. Periksa koneksi internet, lalu tekan tombolnya sekali lagi. Aman diulang: jawaban hanya tercatat satu kali. Kalau tetap gagal, buka lagi tautan ini untuk melihat apakah jawabannya sudah ada, atau hubungi kami.',
      closed:
        'Proposal ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau masa berlakunya habis. Jawaban Anda tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
      limited:
        'Terlalu banyak percobaan dalam waktu singkat, jadi jawaban Anda belum terkirim. Tunggu sekitar {minutes} menit, lalu tekan tombolnya lagi. Tulisan Anda masih ada di sini.',
      refused:
        'Jawaban Anda tidak bisa dikirim dari halaman ini dan tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
    },
    inDoubt: {
      note:
        'Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Anda bisa mengirimnya lagi, membuka lagi tautan ini untuk melihat apakah jawabannya sudah ada, atau menghubungi kami.',
      closed:
        'Proposal ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau masa berlakunya habis. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Hubungi kami supaya kami periksa. Tulisan Anda masih ada di sini, jadi bisa ikut dikirim.',
      limited:
        'Terlalu banyak percobaan dalam waktu singkat. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Tunggu sekitar {minutes} menit lalu tekan tombolnya lagi, buka lagi tautan ini untuk melihat apakah jawabannya sudah ada, atau hubungi kami. Tulisan Anda masih ada di sini.',
      refused:
        'Halaman ini sedang tidak bisa mengirim jawaban. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Buka lagi tautan ini untuk melihat apakah jawabannya sudah ada, atau hubungi kami. Tulisan Anda masih ada di sini.',
    },
    notices: {
      sent: 'Jawaban Anda sudah kami terima.',
      repeated: 'Jawaban Anda sebenarnya sudah masuk. Tercatat satu kali.',
      other:
        'Proposal ini sudah dijawab sebelumnya, jadi yang baru saja Anda kirim tidak tercatat. Di bawah ini jawaban yang ada pada kami. Kalau tidak sesuai, hubungi kami.',
    },
    unsent: 'Tulisan Anda yang tidak tercatat',
    results: {
      setuju: { heading: 'Proposal ini sudah disetujui', by: 'Disetujui oleh', after: 'Terima kasih. Kami akan menghubungi Anda untuk langkah berikutnya.' },
      revisi: { heading: 'Revisi sudah diminta', by: 'Diminta oleh', after: 'Terima kasih. Kami baca pesannya, lalu menghubungi Anda.' },
      tolak: { heading: 'Proposal ini ditolak', by: 'Ditolak oleh', after: 'Terima kasih sudah memberi tahu kami.' },
    },
    resultNote: 'Pesan',
    fallback: 'Formulirnya bermasalah, atau ingin bicara dulu?',
    contactLink: 'Hubungi kami lewat WhatsApp atau email',
    noScript:
      'Formulir ini membutuhkan JavaScript, yang sedang mati di browser Anda. Seluruh dokumen tetap bisa dibaca. Untuk menjawab, kirim keputusan Anda dan nomor proposalnya lewat WhatsApp atau email.',
  },
  contact: {
    heading: 'Ada pertanyaan tentang dokumen ini?',
    body: 'Tanyakan dulu sebelum memutuskan. Kami siap membahasnya bersama Anda.',
    privateLink: 'Tautan ini pribadi. Siapa pun yang memilikinya bisa membaca dan menjawab dokumen ini, jadi bagikan seperlunya.',
  },
};

export const REVIEW_COPY: Record<ClientLocale, ReviewCopy> = { en, id };

/**
 * For a link that opens nothing. Always in both languages: the language of a closed link would tell it
 * apart from one that never existed.
 */
export const CLOSED_COPY: Record<ClientLocale, { heading: string; body: string }> = {
  en: {
    heading: 'This link was not found or has been replaced',
    body: 'There may be a newer link, or the time to answer may be over. Contact us and we will help you further.',
  },
  id: {
    heading: 'Tautan ini tidak ditemukan atau sudah diganti',
    body: 'Mungkin ada tautan yang lebih baru, atau waktu untuk menjawab sudah habis. Hubungi kami, nanti kami bantu.',
  },
};

/** `a, b and c`, in the language of the page. */
export const listed = (parts: string[], locale: ClientLocale): string =>
  new Intl.ListFormat(locale === 'en' ? 'en-GB' : 'id-ID').format(parts);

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

/** For the two pages above, where the language is not known. */
export const CONTACT_BOTH = 'Contact colonyhub · Hubungi colonyhub';

/** Puts values in the places that a text marks with `{name}`. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => String(values[name] ?? place));
