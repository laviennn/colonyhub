import { daysBetween, plural, type IsoDate } from './common';
import type { ReviewDecision, ReviewKind } from './reviews';

/* What needs someone today. It is worked out from the records each time and never stored. */

export const ATTENTION_KINDS = [
  'follow_up',
  'proposal_expiring',
  'project_due',
  'deliverable_due',
  'milestone_to_invoice',
  'invoice_draft',
  'invoice_due',
  'renewal',
  'report_due',
  'content_due',
  'worker_late',
] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];

export const ATTENTION_STATES = ['terlambat', 'hari_ini', 'mendatang'] as const;
export type AttentionState = (typeof ATTENTION_STATES)[number];
export const ATTENTION_STATE_LABELS: Record<AttentionState, string> = {
  terlambat: 'Overdue',
  hari_ini: 'Today',
  mendatang: 'Upcoming',
};

/** `Menu` is the MenuKey of packages/db, which this package cannot import. */
export type AttentionItem<Menu extends string = string> = {
  kind: AttentionKind;
  state: AttentionState;
  /** Never an amount, a phone number or an email address: it is sent by email too. */
  title: string;
  clientName: string | null;
  dueOn: IsoDate;
  href: string;
  /** The menu someone must be able to see to get this item. */
  menu: Menu;
};

export type ClientAnswer = {
  decidedAt: string;
  clientName: string;
  kind: ReviewKind;
  decision: ReviewDecision;
  /** How many items of one link got this answer. */
  count: number;
  href: string;
};

/** Something that is due today is not late yet. */
export function attentionState(dueOn: IsoDate, today: IsoDate): AttentionState {
  if (dueOn < today) return 'terlambat';
  return dueOn === today ? 'hari_ini' : 'mendatang';
}

/** Late ones first and the oldest of them on top, then today, then what comes next. */
export function sortAttention<T extends Pick<AttentionItem, 'state' | 'dueOn'>>(items: readonly T[]): T[] {
  const rank = (item: T) => ATTENTION_STATES.indexOf(item.state);
  return [...items].sort((a, b) => rank(a) - rank(b) || a.dueOn.localeCompare(b.dueOn));
}

/** 2 days overdue, Today, Tomorrow or In 3 days. */
export function dueText({ state, dueOn }: Pick<AttentionItem, 'state' | 'dueOn'>, today: IsoDate): string {
  const days = daysBetween(today, dueOn);
  // The scheduler can be late since earlier today.
  if (state === 'terlambat') return days < 0 ? `${plural(-days, 'day')} overdue` : 'Overdue';
  if (days === 0) return 'Today';
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

const PRIVATE = [
  // Email addresses.
  /[^\s@<>()]+@[^\s@<>()]+\.[^\s@<>(),;]+/g,
  // Amounts: Rp 1.500.000, 10 juta, 1.500.000.
  /\b(?:rp|idr)\.?\s*\d[\d.,]*(?:\s*(?:jt|juta|rb|ribu|miliar|m|k)\b)?/gi,
  /\b\d[\d.,]*\s*(?:jt|juta|rb|ribu|miliar)\b/gi,
  /(?<![\d.,])\d{1,3}(?:[.,]\d{3}){2,}(?![\d.,]*\d)/g,
  // Phone numbers: 0812-3456-7890, +62 812 3456 7890.
  /(?<![\d-])(?:\+\s*\d|0|62)(?:[\s().-]*\d){7,}/g,
];

/** Names that people typed can hold what must not leave the Command Center. Each of those becomes `…`. */
export function withoutPrivateText(text: string): string {
  return PRIVATE.reduce((shown, pattern) => shown.replace(pattern, '…'), text);
}
