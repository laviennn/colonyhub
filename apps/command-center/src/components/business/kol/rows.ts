import {
  formatRupiah,
  parseRupiah,
  type KolRate,
  type PlacementResult,
  type PlatformAccount,
} from '@colonyhub/content/business';
import { formatDate, labelOf, rupiahText, rupiahValue } from '../shared';
import { PLATFORM_LABELS } from './labels';

/*
 * A form holds lists of text, so every row is one text: its fields in a fixed order. The order here is the
 * order of the columns in the forms.
 */
export const packRow = (fields: readonly string[]): string => JSON.stringify(fields);
export const unpackRow = (row: string): string[] => JSON.parse(row) as string[];

export const formatFollowers = (count: number) => count.toLocaleString('id-ID');

export const ACCOUNT_FIELDS = ['platform', 'handle', 'followers', 'followersAsOf'] as const;
export const accountRows = (accounts: readonly PlatformAccount[]): string[] =>
  accounts.map(({ platform, handle, followers, followersAsOf }) =>
    packRow([platform, handle, followers === null ? '' : formatFollowers(followers), followersAsOf ?? '']),
  );
export const accountsOf = (rows: readonly string[]) =>
  rows.map(unpackRow).map(([platform, handle, followers = '', followersAsOf]) => {
    const text = followers.replace(/[.\s]/g, '');
    // What is no number goes along as it is, so the server refuses it at the field.
    const count = text === '' ? null : /^\d+$/.test(text) ? Number(text) : followers;
    return { platform, handle, followers: count, followersAsOf: count === null ? null : followersAsOf || null };
  });

export const RATE_FIELDS = ['label', 'amount', 'validFrom'] as const;
export const rateRows = (rates: readonly KolRate[]): string[] =>
  rates.map(({ label, amount, validFrom }) => packRow([label, rupiahText(amount), validFrom]));
export const ratesOf = (rows: readonly string[]) =>
  rows.map(unpackRow).map(([label, amount = '', validFrom]) => ({ label, amount: rupiahValue(amount), validFrom }));

export const RESULT_FIELDS = ['metric', 'value', 'source', 'recordedOn'] as const;
export const resultRows = (results: readonly PlacementResult[]): string[] =>
  results.map(({ metric, value, source, recordedOn }) => packRow([metric, value, source, recordedOn]));
export const resultsOf = (rows: readonly string[]) =>
  rows.map(unpackRow).map(([metric, value, source, recordedOn]) => ({ metric, value, source, recordedOn }));

/** For the notice about a change by someone else. */
export const showAccount = (row: string) => {
  const [platform = '', handle, followers] = unpackRow(row);
  return `${labelOf(PLATFORM_LABELS)(platform)} @${handle}${followers ? ` (${followers})` : ''}`;
};
export const showRate = (row: string) => {
  const [label, amount = ''] = unpackRow(row);
  const parsed = parseRupiah(amount);
  return `${label}: ${parsed === null ? amount : formatRupiah(parsed)}`;
};
export const showResult = (row: string) => {
  const [metric, value, , recordedOn] = unpackRow(row);
  return `${metric}: ${value}${recordedOn ? `, ${formatDate(recordedOn)}` : ''}`;
};

/** "Kuliner, ibu dan anak" as the list the server wants. */
export const nichesOf = (text: string) => text.split(',').map((niche) => niche.trim()).filter(Boolean);
