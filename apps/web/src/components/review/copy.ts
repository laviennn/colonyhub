import { PROPOSAL_TEXT, type ClientLocale, type ContentChannel, type ContentFormat, type ReviewDecision } from '@colonyhub/content/business';

/*
 * Every text of the pages that clients open with a link, except those of the proposal itself: paper has
 * these too, so they are in packages/content. Each language is written on its own.
 *
 * Only for the server. What the browser needs is handed over, or is in unavailable-copy.ts.
 */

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
    waiting: string;
    toAnswer: string;
    toResult: string;
  };
  /** What an approval covers, for the parts that the proposal has. */
  parts: Record<'summary' | 'scope' | 'exclusions' | 'price' | 'payment' | 'milestones' | 'assumptions', string>;
  form: FormCopy;
  contact: { heading: string; body: string; privateLink: string };
};

/** A deliverable: the client looks at the result elsewhere and approves it or asks for changes. */
export type DeliverableCopy = Record<
  | 'waiting'
  | 'toAnswer'
  | 'toResult'
  | 'preparedFor'
  | 'project'
  | 'sentOn'
  | 'until'
  | 'resultHeading'
  | 'resultHint'
  | 'openResult'
  | 'newTab'
  | 'subject'
  | 'link',
  string
> & { form: FormCopy };

const en: ReviewCopy = {
  metaTitle: 'A document from colonyhub',
  skip: 'Skip to the document',
  proposal: {
    waiting: 'This proposal is waiting for your answer.',
    toAnswer: 'Go to your answer',
    toResult: 'See the answer',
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
      setuju: { heading: PROPOSAL_TEXT.en.approved, by: PROPOSAL_TEXT.en.approvedBy, after: 'Thank you. We will contact you about the next step.' },
      revisi: { heading: 'Changes were requested', by: 'Requested by', after: 'Thank you. We will read the message and get back to you.' },
      tolak: { heading: PROPOSAL_TEXT.en.declined, by: 'Declined by', after: 'Thank you for letting us know.' },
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
    waiting: 'Proposal ini menunggu jawaban Anda.',
    toAnswer: 'Ke bagian jawaban',
    toResult: 'Lihat jawabannya',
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
      setuju: { heading: PROPOSAL_TEXT.id.approved, by: PROPOSAL_TEXT.id.approvedBy, after: 'Terima kasih. Kami akan menghubungi Anda untuk langkah berikutnya.' },
      revisi: { heading: 'Revisi sudah diminta', by: 'Diminta oleh', after: 'Terima kasih. Kami baca pesannya, lalu menghubungi Anda.' },
      tolak: { heading: PROPOSAL_TEXT.id.declined, by: 'Ditolak oleh', after: 'Terima kasih sudah memberi tahu kami.' },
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

const enDeliverable: DeliverableCopy = {
  waiting: 'This result is waiting for your answer.',
  toAnswer: 'Go to your answer',
  toResult: 'See the answer',
  preparedFor: 'Made for',
  project: 'Project',
  sentOn: 'Sent on',
  until: 'You can answer until',
  resultHeading: 'The result',
  resultHint: 'Look at the result first, then come back to this page to answer. It opens in a new tab.',
  openResult: 'Open the result',
  newTab: '(new tab)',
  subject: 'Result',
  link: 'Link to the result',
  form: {
    ...en.form,
    choices: {
      ...en.form.choices,
      setuju: { label: 'Approve', hint: 'This result is good as it is.' },
      revisi: { label: 'Ask for changes', hint: 'Something needs to be different first.' },
    },
    errors: { ...en.form.errors, choice: 'Choose one of the two answers.' },
    meaning: {
      ...en.form.meaning,
      setuju:
        'By sending this you approve this result as you see it through the link on this page. We record your name, your answer and the time. You cannot change the answer on this page afterwards, but you can always contact us.',
      revisi:
        'You are not approving this result yet. We receive your message and record your name, your answer and the time. You cannot send a second answer through this link. When the changes are made, you get a new one.',
    },
    send: { ...en.form.send, setuju: 'Approve this result' },
    failures: {
      ...en.form.failures,
      closed:
        'This result can no longer be answered here. It was changed or withdrawn, or the last day to answer has passed. Your answer was not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
    },
    inDoubt: {
      ...en.form.inDoubt,
      closed:
        'This result can no longer be answered here. It was changed or withdrawn, or the last day to answer has passed. We cannot tell whether the answer you sent before has arrived. Contact us and we will check. What you typed is still here, so you can send it along.',
    },
    notices: {
      ...en.form.notices,
      other:
        'This result had already been answered, so what you just sent was not recorded. Below is the answer we have. If it is not right, contact us.',
    },
    results: {
      ...en.form.results,
      setuju: { heading: 'This result is approved', by: 'Approved by', after: 'Thank you. We will go on from here.' },
    },
    noScript:
      'The form needs JavaScript, which is turned off in this browser. You can still open the result. To answer, send us your decision on WhatsApp or by email.',
  },
};

const idDeliverable: DeliverableCopy = {
  waiting: 'Hasil ini menunggu jawaban Anda.',
  toAnswer: 'Ke bagian jawaban',
  toResult: 'Lihat jawabannya',
  preparedFor: 'Dibuat untuk',
  project: 'Proyek',
  sentOn: 'Dikirim',
  until: 'Bisa dijawab sampai',
  resultHeading: 'Hasil kerja',
  resultHint: 'Lihat dulu hasilnya, lalu kembali ke halaman ini untuk menjawab. Hasilnya terbuka di tab baru.',
  openResult: 'Buka hasilnya',
  newTab: '(tab baru)',
  subject: 'Hasil',
  link: 'Tautan hasil',
  form: {
    ...id.form,
    choices: {
      ...id.form.choices,
      setuju: { label: 'Setujui', hint: 'Hasil ini sudah sesuai.' },
      revisi: { label: 'Minta revisi', hint: 'Ada yang perlu diubah dulu.' },
    },
    errors: { ...id.form.errors, choice: 'Pilih salah satu dari dua jawaban.' },
    meaning: {
      ...id.form.meaning,
      setuju:
        'Dengan mengirim ini, Anda menyetujui hasil yang Anda lihat lewat tautan di halaman ini. Kami mencatat nama, jawaban, dan waktunya. Setelah dikirim, jawaban tidak bisa diubah di halaman ini, tetapi Anda selalu bisa menghubungi kami.',
      revisi:
        'Anda belum menyetujui hasil ini. Kami menerima pesan Anda dan mencatat nama, jawaban, dan waktunya. Tautan ini hanya bisa dijawab sekali. Setelah revisinya jadi, Anda mendapat tautan baru.',
    },
    send: { ...id.form.send, setuju: 'Setujui hasil ini' },
    failures: {
      ...id.form.failures,
      closed:
        'Hasil ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau waktu menjawabnya habis. Jawaban Anda tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
    },
    inDoubt: {
      ...id.form.inDoubt,
      closed:
        'Hasil ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau waktu menjawabnya habis. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Hubungi kami supaya kami periksa. Tulisan Anda masih ada di sini, jadi bisa ikut dikirim.',
    },
    notices: {
      ...id.form.notices,
      other:
        'Hasil ini sudah dijawab sebelumnya, jadi yang baru saja Anda kirim tidak tercatat. Di bawah ini jawaban yang ada pada kami. Kalau tidak sesuai, hubungi kami.',
    },
    results: {
      ...id.form.results,
      setuju: { heading: 'Hasil ini sudah disetujui', by: 'Disetujui oleh', after: 'Terima kasih. Kami lanjutkan dari sini.' },
    },
    noScript:
      'Formulir ini membutuhkan JavaScript, yang sedang mati di browser Anda. Hasilnya tetap bisa dibuka. Untuk menjawab, kirim keputusan Anda lewat WhatsApp atau email.',
  },
};

export const DELIVERABLE_COPY: Record<ClientLocale, DeliverableCopy> = { en: enDeliverable, id: idDeliverable };

/** The content of a month: every item gets an answer of its own, and they are sent together. */
export type ContentCopy = {
  preparedFor: string;
  title: string;
  intro: string;
  facts: { count: string; sentOn: string; until: string };
  channels: Record<ContentChannel, string>;
  formats: Record<ContentFormat, string>;
  noDate: string;
  caption: string;
  openAsset: string;
  legend: string;
  choices: Record<'setuju' | 'revisi', string>;
  note: string;
  recorded: Record<'setuju' | 'revisi', string>;
  itemClosed: string;
  approveRest: string;
  sendHeading: string;
  meaning: string;
  /** `{approved}`, `{changes}` and `{open}` are numbers. */
  summary: string;
  send: string;
  errors: { nothing: string; note: string };
  failures: { closed: string; limited: string; refused: string };
  inDoubt: { closed: string; limited: string; refused: string };
  /** `{count}` is how many answers arrived, `{titles}` names items. */
  notices: { stored: string; closed: string; other: string };
  done: { heading: string; body: string };
  /** `{answered}` of `{count}`. */
  progress: string;
  toSend: string;
  noScript: string;
};

const enContent: ContentCopy = {
  preparedFor: 'Made for',
  title: 'Planned content',
  intro: 'Read each item, then approve it or ask for changes. You can answer some now and the rest later through the same link.',
  facts: { count: 'Items', sentOn: 'Sent on', until: 'You can answer until' },
  channels: {
    instagram: 'Instagram',
    tiktok: 'TikTok',
    youtube: 'YouTube',
    linkedin: 'LinkedIn',
    facebook: 'Facebook',
    x: 'X',
    blog: 'Blog',
    lainnya: 'Other channel',
  },
  formats: { feed: 'Post', story: 'Story', reels: 'Reel', video: 'Video', artikel: 'Article', lainnya: 'Other format' },
  noDate: 'Date to be decided',
  caption: 'Caption',
  openAsset: 'Open the image or video (new tab)',
  legend: 'Your answer',
  choices: { setuju: 'Approve', revisi: 'Ask for changes' },
  note: 'What should change?',
  recorded: { setuju: 'Approved by', revisi: 'Changes requested by' },
  itemClosed: 'This item has changed or was withdrawn since we sent it, so it cannot be answered here. You will get a new link if we need your answer.',
  approveRest: 'Approve everything without an answer',
  sendHeading: 'Send your answers',
  meaning: 'We record your name, your answers and the time. An answer cannot be changed on this page once it is sent, but you can always contact us.',
  summary: '{approved} approved, {changes} with changes, {open} without an answer.',
  send: 'Send my answers',
  errors: {
    nothing: 'Answer at least one item first.',
    note: 'Tell us what should change. One short sentence is enough.',
  },
  failures: {
    closed:
      'These items can no longer be answered here. They were changed or withdrawn, or the last day to answer has passed. Your answers were not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
    limited:
      'There were many attempts in a short time, so your answers were not sent yet. Wait about {minutes} min, then press the button again. What you typed is still here.',
    refused:
      'Your answers could not be sent from this page and were not recorded. What you typed is still here, so you can send it to us on WhatsApp or by email.',
  },
  inDoubt: {
    closed:
      'These items can no longer be answered here. We cannot tell whether the answers you sent before have arrived. Contact us and we will check. What you typed is still here.',
    limited:
      'There were many attempts in a short time. We cannot tell whether the answers you sent before have arrived. Wait about {minutes} min and press the button again, or contact us. What you typed is still here.',
    refused:
      'This page cannot send your answers right now. We cannot tell whether the answers you sent before have arrived. Open this link again to see them, or contact us. What you typed is still here.',
  },
  notices: {
    stored: 'Your answers have arrived: {count}.',
    closed: 'Not recorded, because this changed or was withdrawn after we sent it: {titles}.',
    other: 'Already answered before, so what you just sent was not recorded: {titles}. The answer we have is shown at the item.',
  },
  done: { heading: 'Everything has an answer', body: 'Thank you. We will go on from here.' },
  progress: '{answered} of {count} answered',
  toSend: 'Go to sending',
  noScript:
    'Answering needs JavaScript, which is turned off in this browser. You can still read everything. To answer, send us your decisions on WhatsApp or by email.',
};

const idContent: ContentCopy = {
  preparedFor: 'Dibuat untuk',
  title: 'Rencana konten',
  intro: 'Baca kontennya satu per satu, lalu setujui atau minta revisi. Boleh dijawab sebagian dulu, sisanya nanti lewat tautan yang sama.',
  facts: { count: 'Jumlah konten', sentOn: 'Dikirim', until: 'Bisa dijawab sampai' },
  channels: { ...enContent.channels, lainnya: 'Kanal lain' },
  formats: { feed: 'Feed', story: 'Story', reels: 'Reels', video: 'Video', artikel: 'Artikel', lainnya: 'Format lain' },
  noDate: 'Tanggal belum ditentukan',
  caption: 'Caption',
  openAsset: 'Buka gambar atau videonya (tab baru)',
  legend: 'Jawaban Anda',
  choices: { setuju: 'Setujui', revisi: 'Minta revisi' },
  note: 'Apa yang perlu diubah?',
  recorded: { setuju: 'Disetujui oleh', revisi: 'Revisi diminta oleh' },
  itemClosed: 'Konten ini sudah berubah atau ditarik sejak dikirim, jadi tidak bisa dijawab di sini. Anda mendapat tautan baru kalau jawaban Anda masih kami perlukan.',
  approveRest: 'Setujui semua yang belum dijawab',
  sendHeading: 'Kirim jawaban Anda',
  meaning: 'Kami mencatat nama, jawaban, dan waktunya. Setelah dikirim, jawaban tidak bisa diubah di halaman ini, tetapi Anda selalu bisa menghubungi kami.',
  summary: '{approved} disetujui, {changes} minta revisi, {open} belum dijawab.',
  send: 'Kirim jawaban',
  errors: {
    nothing: 'Jawab paling sedikit satu konten dulu.',
    note: 'Tulis apa yang perlu diubah. Satu kalimat singkat sudah cukup.',
  },
  failures: {
    closed:
      'Konten ini sudah tidak bisa dijawab di sini. Isinya sudah berubah, tautannya ditutup, atau waktu menjawabnya habis. Jawaban Anda tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
    limited:
      'Terlalu banyak percobaan dalam waktu singkat, jadi jawaban Anda belum terkirim. Tunggu sekitar {minutes} menit, lalu tekan tombolnya lagi. Tulisan Anda masih ada di sini.',
    refused:
      'Jawaban Anda tidak bisa dikirim dari halaman ini dan tidak tercatat. Tulisan Anda masih ada di sini, jadi bisa dikirim ke kami lewat WhatsApp atau email.',
  },
  inDoubt: {
    closed:
      'Konten ini sudah tidak bisa dijawab di sini. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Hubungi kami supaya kami periksa. Tulisan Anda masih ada di sini.',
    limited:
      'Terlalu banyak percobaan dalam waktu singkat. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Tunggu sekitar {minutes} menit lalu tekan tombolnya lagi, atau hubungi kami. Tulisan Anda masih ada di sini.',
    refused:
      'Halaman ini sedang tidak bisa mengirim jawaban. Kami belum bisa memastikan apakah jawaban yang Anda kirim sebelumnya sudah masuk. Buka lagi tautan ini untuk melihatnya, atau hubungi kami. Tulisan Anda masih ada di sini.',
  },
  notices: {
    stored: 'Jawaban Anda sudah kami terima: {count}.',
    closed: 'Tidak tercatat, karena berubah atau ditarik setelah dikirim: {titles}.',
    other: 'Sudah dijawab sebelumnya, jadi yang baru saja Anda kirim tidak tercatat: {titles}. Jawaban yang ada pada kami tertulis di kontennya.',
  },
  done: { heading: 'Semua konten sudah dijawab', body: 'Terima kasih. Kami lanjutkan dari sini.' },
  progress: '{answered} dari {count} sudah dijawab',
  toSend: 'Ke bagian kirim',
  noScript:
    'Untuk menjawab dibutuhkan JavaScript, yang sedang mati di browser Anda. Semua konten tetap bisa dibaca. Untuk menjawab, kirim keputusan Anda lewat WhatsApp atau email.',
};

export const CONTENT_COPY: Record<ClientLocale, ContentCopy> = { en: enContent, id: idContent };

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

/** For pages where the language is not known. */
export const CONTACT_BOTH = 'Contact colonyhub · Hubungi colonyhub';
