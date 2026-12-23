import { LOAD_LABELS } from './labels';
import type { Assignee } from './types';

/** "Rina · 5 dari 5, penuh". Someone who is full can still be chosen. */
export const loadText = ({ name, active, maxActive, state }: Pick<Assignee, 'name' | 'active' | 'maxActive' | 'state'>) =>
  `${name} · ${active} dari ${maxActive}, ${LOAD_LABELS[state]}`;

/** Everyone who can get work, and whoever has it now even when that person stopped. */
export function assigneeOptions(assignees: Assignee[], current: string | null): (readonly [string, string])[] {
  return assignees
    .filter(({ id, status }) => status === 'aktif' || id === current)
    .map((person) => [person.id, person.status === 'aktif' ? loadText(person) : `${person.name} (nonaktif)`] as const);
}
