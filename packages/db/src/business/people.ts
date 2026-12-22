import { eq, sql } from 'drizzle-orm';
import { users } from '../schema';
import { getBusinessDb } from './runtime';

/** Someone with an account, without the email address, so a screen can offer them as an owner. */
export type Person = { id: string; name: string; active: boolean };

/** Disabled accounts are included, because older records may still name one as the owner. */
export async function listPeople(): Promise<Person[]> {
  return getBusinessDb()
    .select({
      id: users.id,
      name: users.displayName,
      active: sql<boolean>`${eq(users.status, 'active')}`,
    })
    .from(users)
    .orderBy(sql`lower(${users.displayName})`, users.id);
}
