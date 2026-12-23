/** The tabs of /clients, by their value of `?bagian=`. */
export const CLIENT_TABS = { prospek: 'Prospek', klien: 'Klien', perpanjangan: 'Perpanjangan' } as const;
export type ClientTab = keyof typeof CLIENT_TABS;

/** Anything unknown opens the first tab. */
export function clientTab(value: unknown): ClientTab {
  return typeof value === 'string' && Object.hasOwn(CLIENT_TABS, value) ? (value as ClientTab) : 'prospek';
}
