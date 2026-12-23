import type { BusinessProfile, ClientLocale } from '@colonyhub/content/business';

/** What a document prints about colonyhub itself. A part that is missing is null and takes no room. */
export type Letterhead = {
  legalName: string | null;
  address: string | null;
  email: string | null;
  phone: string | null;
  taxId: string | null;
  /** At the end of the document. */
  footer: string | null;
};

const FOOTER_NAMES: Record<ClientLocale, string> = {
  id: 'Indonesian footer',
  en: 'English footer',
};

/**
 * Hand this to a document, never the profile: that one also holds the bank accounts. An invoice needs
 * one of those and has to ask for it by itself. `missing` names what is not filled in, for the screen.
 */
export function letterheadOf(
  profile: Omit<BusinessProfile, 'bankAccounts' | 'revision'> | null,
  locale: ClientLocale,
): { letterhead: Letterhead; missing: string[] } {
  const filled = (text: string | null | undefined) => text?.trim() || null;
  const letterhead: Letterhead = {
    legalName: filled(profile?.legalName),
    address: filled(profile?.address),
    email: filled(profile?.email),
    phone: filled(profile?.phone),
    taxId: filled(profile?.taxId),
    footer: filled(profile?.documentFooter[locale]),
  };
  const names: Record<keyof Letterhead, string> = {
    legalName: 'legal name',
    address: 'address',
    email: 'email',
    phone: 'phone',
    taxId: 'NPWP',
    footer: FOOTER_NAMES[locale],
  };
  const parts = Object.keys(names) as (keyof Letterhead)[];
  return { letterhead, missing: parts.filter((part) => letterhead[part] === null).map((part) => names[part]) };
}
