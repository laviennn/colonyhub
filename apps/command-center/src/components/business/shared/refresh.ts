import { isUnsettled, type Answer } from './requests';

/** What a refusal says about the page: gone, changed by someone else, or no longer allowed as things are. */
const OUT_OF_DATE = [404, 409, 422];

/**
 * Whether the page has to load its data again after an answer. `later`: the change may be stored, so once
 * the user is done with what asked for it. `never` keeps the page as it is: without a session, a refresh
 * would lead to the login page and drop everything typed.
 */
export function refreshAfter(answer: Answer<unknown>): 'now' | 'later' | 'never' {
  if (answer.ok) return 'now';
  if (isUnsettled(answer)) return 'later';
  return OUT_OF_DATE.includes(answer.status) ? 'now' : 'never';
}

/** Without a connection it waits for one, because the router would leave the page for an error of the browser. */
export function refreshPage(router: { refresh: () => void }): void {
  if (navigator.onLine) router.refresh();
  else window.addEventListener('online', () => router.refresh(), { once: true });
}
