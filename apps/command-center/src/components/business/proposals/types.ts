import type { ProposalDetail, ProposalListItem } from '@colonyhub/db';
import type { WithoutTimestamps } from '../shared';

/** What this user may do, decided on the server. The API checks it again. */
export type ProposalAccess = {
  edit: boolean;
  /** Sends proposals and manages their links. */
  publish: boolean;
  /** Cancels drafts. */
  delete: boolean;
};

export type ProposalItem = WithoutTimestamps<ProposalListItem>;

/** A value as JSON carries it, for screens that show the timestamps too. */
export type AsJson<T> = T extends Date
  ? string
  : T extends (infer Item)[]
    ? AsJson<Item>[]
    : T extends object
      ? { [K in keyof T]: AsJson<T[K]> }
      : T;

/** Makes what a page read equal to what the API answers. */
export const asJson = <T,>(value: T) => JSON.parse(JSON.stringify(value)) as AsJson<T>;

export type ProposalView = AsJson<ProposalDetail>;
export type LinkView = ProposalView['links'][number];

/** What only people who may see clients get. */
export type ClientExtras = {
  leads: { id: string; title: string }[];
  /** Of the main contact, for WhatsApp. */
  whatsappDigits: string | null;
};
