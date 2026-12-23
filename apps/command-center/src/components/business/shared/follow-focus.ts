/** `checkVisibility` is missing in older Safari. */
export const isVisible = (element: HTMLElement | null | undefined): element is HTMLElement =>
  !!element && element.getClientRects().length > 0;

/**
 * Whether the focus may move to a record that a save put in another place: only when the focus got lost
 * with the old place, or is still on what matches `from`, the button that started it. Otherwise the user
 * is busy elsewhere already.
 */
export function mayMoveFocus(from: string): boolean {
  const active = document.activeElement;
  return !active || active === document.body || active.closest(from) !== null;
}
