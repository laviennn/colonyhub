import type { Person } from '@colonyhub/db';

/** Everyone who can own a record now, and the stored owner even when that account is disabled. */
export function ownerOptions(people: Person[], ownerId: string | null): (readonly [string, string])[] {
  return people
    .filter(({ id, active }) => active || id === ownerId)
    .map(({ id, name, active }) => [id, active ? name : `${name} (disabled account)`] as const);
}

export const ownerName = (people: Person[], ownerId: string | null) =>
  ownerOptions(people, ownerId).find(([id]) => id === ownerId)?.[1] ?? 'None yet';
