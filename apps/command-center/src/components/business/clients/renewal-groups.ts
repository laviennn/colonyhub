import { shiftDate, type RenewalStatus } from '@colonyhub/content/business';

const SOON_DAYS = 30;

/** Groups for the renewals tab. `items` come sorted by date, and stay so inside a group. */
export function groupRenewals<T extends { expiresOn: string; status: RenewalStatus }>(items: T[], today: string) {
  const soon = shiftDate(today, { days: SOON_DAYS });
  const active = items.filter(({ status }) => status === 'aktif');
  return [
    { title: 'Terlambat', items: active.filter(({ expiresOn }) => expiresOn < today) },
    { title: '30 hari ke depan', items: active.filter(({ expiresOn }) => expiresOn >= today && expiresOn <= soon) },
    { title: 'Nanti', items: active.filter(({ expiresOn }) => expiresOn > soon) },
    { title: 'Dihentikan', items: items.filter(({ status }) => status === 'dihentikan') },
  ].filter((group) => group.items.length > 0);
}
