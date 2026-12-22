import { and, eq, exists, ilike, like, or, type SQL } from 'drizzle-orm';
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

function containing(text: string): string {
  return `%${text.replace(/[\\%_]/g, '\\$&')}%`;
}

/** Digits as they are stored, also for the first part of a number: 0812 is found as 62812. */
function phoneDigits(q: string): string | null {
  if (!/^[+\d\s().-]+$/.test(q)) return null;
  const digits = q.replace(/\D/g, '').replace(/^00/, '').replace(/^(62)?0/, '62');
  return digits.length >= 4 ? digits : null;
}

/** Finds the text in the name of the client or of one of its contacts, or a number in WhatsApp. */
export function matchesClient(q: string | undefined): SQL | undefined {
  // Postgres refuses the character 0 in any text.
  const text = q?.replaceAll('\0', '').trim();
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
          digits ? like(clientContacts.whatsappDigits, `%${digits}%`) : undefined,
        ),
      ),
    );
  return or(ilike(clients.name, containing(text)), exists(contact));
}
