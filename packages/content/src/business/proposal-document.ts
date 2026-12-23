import { COLONY_UNITS } from '../services';
import { clientDate } from './client-dates';
import type { ClientLocale } from './clients';
import { UNIT_SLUGS, type UnitSlug } from './common';
import { formatRupiah } from './money';
import { monthlyDuration, ON_APPROVAL, proposalTotals, type ProposalDraft } from './proposals';
import type { ProposalSnapshot } from './reviews';

/*
 * A sent proposal in words, for the page that the client opens and for paper. Both must say the same, so
 * neither has texts or sums of its own for the document. Use it on the server only: a browser that gets
 * the finished page needs none of this.
 */

export type ProposalText = {
  preparedFor: string;
  number: string;
  version: string;
  sentOn: string;
  validUntil: string;
  /** After the date, because the day counts in Jakarta. */
  endOfDay: string;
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
  /** When a client approved it: the heading, and what comes before the name. */
  approved: string;
  approvedBy: string;
  /** The heading when a client declined it. */
  declined: string;
};

const en: ProposalText = {
  preparedFor: 'Proposal for',
  number: 'Number',
  version: 'Version',
  sentOn: 'Sent on',
  validUntil: 'Valid until',
  endOfDay: 'end of the day in Jakarta',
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
  approved: 'This proposal is approved',
  approvedBy: 'Approved by',
  declined: 'This proposal was declined',
};

const id: ProposalText = {
  preparedFor: 'Proposal untuk',
  number: 'Nomor',
  version: 'Versi',
  sentOn: 'Dikirim',
  validUntil: 'Berlaku sampai',
  endOfDay: 'pukul 24.00 WIB',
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
  approved: 'Proposal ini sudah disetujui',
  approvedBy: 'Disetujui oleh',
  declined: 'Proposal ini ditolak',
};

/** Each language is written on its own. */
export const PROPOSAL_TEXT: Record<ClientLocale, ProposalText> = { en, id };

/** Puts values in the places that a text marks with `{name}`. */
export const fill = (text: string, values: Record<string, string | number>): string =>
  text.replace(/\{(\w+)\}/g, (place, name: string) => String(values[name] ?? place));

/** `value` is an amount or a date. */
export type DocumentRow = { title: string; detail: string | null; value: string };
export type DocumentFact = { term: string; text: string };
export type PriceGroup = { title: string; rows: DocumentRow[]; total: DocumentRow };

/** A part that the proposal does not have is null or an empty list. */
export type ProposalDocument = {
  /** Number, version, the day it was sent and the last day it is valid. */
  facts: DocumentFact[];
  /** The last of the facts. */
  validUntil: DocumentFact;
  summary: string | null;
  scope: { unit: string; items: string[] }[];
  exclusions: string[];
  /** What is paid once, then what is paid every month. */
  prices: PriceGroup[];
  priceIntro: string;
  passthroughNote: string | null;
  installments: DocumentRow[];
  monthly: DocumentFact[] | null;
  milestones: DocumentRow[];
  assumptions: string | null;
};

const unitName = (unit: UnitSlug) => COLONY_UNITS.find(({ slug }) => slug === unit)!.officialName;

export function proposalDocument(snapshot: ProposalSnapshot, locale: ClientLocale): ProposalDocument {
  const text = PROPOSAL_TEXT[locale];
  const { scope, exclusions, lines, milestones, installments, monthly, summary, assumptions } = snapshot.content;
  const day = (date: string) => clientDate(date, locale);
  const once = lines.filter(({ billing }) => billing === 'sekali');
  const perMonth = lines.filter(({ billing }) => billing === 'bulanan');
  const hasBoth = once.length > 0 && perMonth.length > 0;
  const validUntil = { term: text.validUntil, text: `${day(snapshot.validUntil)}, ${text.endOfDay}` };
  const milestoneOf = (id: string | null) => milestones.find((milestone) => milestone.id === id);

  return {
    facts: [
      { term: text.number, text: snapshot.number },
      { term: text.version, text: String(snapshot.versionNo) },
      { term: text.sentOn, text: day(snapshot.sentOn) },
      validUntil,
    ],
    validUntil,
    summary: summary || null,
    scope: UNIT_SLUGS.map((unit) => ({
      unit: unitName(unit),
      items: scope.filter((row) => row.unit === unit).map((row) => row.text),
    })).filter(({ items }) => items.length > 0),
    exclusions: exclusions.map((row) => row.text),
    prices: [
      { title: text.once, totalTitle: text.totalOnce, of: once },
      { title: text.monthly, totalTitle: text.totalMonthly, of: perMonth },
    ]
      .filter((group) => group.of.length > 0)
      .map((group) => ({
        title: group.title,
        rows: group.of.map((line) => priceRow(line, text)),
        total: totalRow(group.totalTitle, group.of, text),
      })),
    priceIntro: hasBoth ? `${text.currency} ${text.twoKinds}` : text.currency,
    passthroughNote: lines.some(({ kind }) => kind === 'titipan') ? text.passthroughMeaning : null,
    installments: installments.map(({ label, amount, milestoneId, dueOn }) => {
      const milestone = milestoneOf(milestoneId);
      const due = dueOn ? day(dueOn) : ON_APPROVAL[locale];
      return {
        title: label,
        detail: milestone ? fill(text.afterMilestone, { milestone: milestone.title }) : due,
        value: formatRupiah(amount),
      };
    }),
    monthly:
      monthly && perMonth.length > 0
        ? [
            { term: text.startsOn, text: monthly.startsOn ? day(monthly.startsOn) : ON_APPROVAL[locale] },
            { term: text.duration, text: monthlyDuration(monthly.months, locale) },
            {
              term: text.invoiceDay,
              text: `${fill(text.everyMonth, { day: monthly.issueDay })}${monthly.issueDay > 28 ? `. ${text.shortMonths}` : ''}`,
            },
          ]
        : null,
    milestones: milestones.map(({ title, dueOn }) => ({
      title,
      detail: null,
      value: dueOn ? day(dueOn) : text.noDate,
    })),
    assumptions: assumptions || null,
  };
}

function priceRow({ description, unit, kind, amount }: ProposalDraft['lines'][number], text: ProposalText): DocumentRow {
  const detail = [unit && unitName(unit), kind === 'titipan' && text.passthrough].filter(Boolean).join(' · ');
  return { title: description, detail: detail || null, value: formatRupiah(amount) };
}

/** The same sums as in the Command Center, for the lines of one kind of billing. */
function totalRow(title: string, lines: ProposalDraft['lines'], text: ProposalText): DocumentRow {
  const { once, monthly, passthrough } = proposalTotals({ lines });
  return {
    title,
    detail: passthrough > 0 ? fill(text.ofWhichPassthrough, { amount: formatRupiah(passthrough) }) : null,
    value: formatRupiah(once + monthly),
  };
}
