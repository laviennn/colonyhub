import { describe, expect, it } from 'vitest';
import type { BusinessProfile } from '@colonyhub/content/business';
import { letterheadOf } from '../letterhead';

const profile: BusinessProfile = {
  legalName: 'PT Contoh Satu',
  address: 'Jalan Contoh 1\nJakarta',
  email: 'tagihan@contoh.test',
  phone: '021 555 0100',
  taxId: '01.234.567.8-901.000',
  bankAccounts: [{ bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' }],
  documentFooter: { id: 'Terima kasih.', en: 'Thank you.' },
  revision: 3,
};

describe('letterheadOf', () => {
  it('takes what is printed in that language and never the bank accounts', () => {
    expect(letterheadOf(profile, 'en')).toEqual({
      letterhead: {
        legalName: 'PT Contoh Satu',
        address: 'Jalan Contoh 1\nJakarta',
        email: 'tagihan@contoh.test',
        phone: '021 555 0100',
        taxId: '01.234.567.8-901.000',
        footer: 'Thank you.',
      },
      missing: [],
    });
    expect(letterheadOf(profile, 'id').letterhead.footer).toBe('Terima kasih.');
  });

  it('names what is missing in the words of Settings', () => {
    const all = ['nama legal', 'alamat', 'email', 'telepon', 'NPWP', 'catatan kaki bahasa Inggris'];
    expect(letterheadOf(null, 'en')).toEqual({
      letterhead: { legalName: null, address: null, email: null, phone: null, taxId: null, footer: null },
      missing: all,
    });
    const partly = { ...profile, address: ' ', taxId: null, documentFooter: { id: '', en: 'Thank you.' } };
    expect(letterheadOf(partly, 'id')).toMatchObject({
      letterhead: { address: null, taxId: null, footer: null, legalName: 'PT Contoh Satu' },
      missing: ['alamat', 'NPWP', 'catatan kaki bahasa Indonesia'],
    });
  });
});
