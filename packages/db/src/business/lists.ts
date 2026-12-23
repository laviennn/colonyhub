import { and, eq, exists, ilike, like, or, type SQL } from 'drizzle-orm';
import type { PgColumn } from 'drizzle-orm/pg-core';
import { isoDateSchema } from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { getBusinessDb } from './runtime';
import { clientContacts, clients } from './schema';

/** Far above what the screens show at once. It keeps one request from reading a whole table. */
export const LIST_LIMIT = 500;

/** `limitReached` means that more records match than `items` holds. */
export type LimitedList<T> = { items: T[]; limitReached: boolean };

/** Expects the rows of a query with `.limit(LIST_LIMIT + 1)`. */
export function limitedList<T>(rows: T[]): LimitedList<T> {
  return { items: rows.slice(0, LIST_LIMIT), limitReached: rows.length > LIST_LIMIT };
}

/**
 * Postgres throws on a malformed id or date. Nothing can match one, so a list is empty then. An empty
 * text means no filter, as a form sends it.
 */
export function isUsableFilter(filter: { ids?: (string | undefined)[]; dates?: (string | undefined)[] }): boolean {
  const { ids = [], dates = [] } = filter;
  return ids.every((id) => !id || isUuid(id)) && dates.every((date) => !date || isoDateSchema.safeParse(date).success);
}

function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

/** Digits as they are stored, also for the first part of a number: 0812 is found as 62812. */
function phoneDigits(q: string): string | null {
  if (!/^[+\d\s().-]+$/.test(q)) return null;
  const digits = q.replace(/\D/g, '').replace(/^00/, '').replace(/^(62)?0/, '62');
  return digits.length >= 4 ? digits : null;
}

/** What someone typed to search. Postgres refuses the character 0 in any text. */
const searchText = (q: string | undefined) => q?.replaceAll('\0', '').trim() || undefined;

/** Finds the text in these columns only. Pass none that the readers of the list may not see. */
export function matchesText(q: string | undefined, ...columns: (PgColumn | SQL)[]): SQL | undefined {
  const text = searchText(q);
  return text === undefined ? undefined : or(...columns.map((column) => ilike(column, containing(text))));
}

/**
 * Finds the text in the name of the client, in the name or email of one of its contacts, or in the
 * `also` columns. A number is looked up in WhatsApp too. Only for lists that need `clients:view`.
 */
export function matchesClient(q: string | undefined, ...also: PgColumn[]): SQL | undefined {
  const text = searchText(q);
  if (!text) return undefined;
  const digits = phoneDigits(text);
  const contact = getBusinessDb()
    .select({ id: clientContacts.id })
    .from(clientContacts)
    .where(
      and(
        eq(clientContacts.clientId, clients.id),
        or(
          ilike(clientContacts.name, containing(text)),
          ilike(clientContacts.email, containing(text)),
          digits ? like(clientContacts.whatsappDigits, `%${digits}%`) : undefined,
        ),
      ),
    );
  return or(matchesText(text, clients.name, ...also), exists(contact));
}
