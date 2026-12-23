import { describe, expect, it } from 'vitest';
import { businessProfileInputSchema } from '../business';

const account = { bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' };
const profile = {
  legalName: 'PT Contoh Satu',
  address: 'Jalan Contoh 1\nJakarta',
  email: 'tagihan@contoh.test',
  phone: '+62 21 555 0100',
  taxId: null,
  bankAccounts: [account],
  documentFooter: { id: 'Terima kasih.', en: 'Thank you.' },
};

function issuesOf(value: unknown): string[] {
  const result = businessProfileInputSchema.safeParse(value);
  if (result.success) return [];
  return result.error.issues.flatMap((issue) =>
    issue.code === 'unrecognized_keys' ? issue.keys.map((key) => [...issue.path, key].join('.')) : [issue.path.join('.')],
  );
}
const accounts = (...bankAccounts: unknown[]) => ({ ...profile, bankAccounts });

describe('businessProfileInputSchema', () => {
  it('takes a whole profile, also before there is a bank account, a tax id or a footer', () => {
    expect(businessProfileInputSchema.parse(profile)).toEqual(profile);
    const small = { ...profile, taxId: ' ', bankAccounts: [], documentFooter: { id: '', en: ' ' } };
    expect(businessProfileInputSchema.parse(small)).toEqual({
      ...small,
      taxId: null,
      documentFooter: { id: '', en: '' },
    });
  });

  it('refuses a missing field instead of keeping or clearing it unseen', () => {
    for (const field of Object.keys(profile)) {
      expect(issuesOf({ ...profile, [field]: undefined }), field).toEqual([field]);
    }
    expect(issuesOf({ ...profile, documentFooter: { id: '' } })).toEqual(['documentFooter.en']);
    for (const field of ['legalName', 'address', 'email', 'phone']) {
      expect(issuesOf({ ...profile, [field]: '  ' }), field).toEqual([field]);
    }
  });

  it('refuses fields it does not know', () => {
    expect(issuesOf({ ...profile, revision: 2 })).toEqual(['revision']);
    expect(issuesOf(accounts({ ...account, pin: '1' }))).toEqual(['bankAccounts.0.pin']);
  });

  it('stores an account number without the spaces and signs it is written with', () => {
    const parsed = businessProfileInputSchema.parse(accounts({ ...account, number: ' 123-456.78 90 ' }));
    expect(parsed.bankAccounts[0]!.number).toBe('1234567890');
    for (const number of ['', '1234', '12345678a!', 'rekening utama', '1'.repeat(35)]) {
      expect(issuesOf(accounts({ ...account, number })), number).toEqual(['bankAccounts.0.number']);
    }
  });

  it('needs the bank and the holder of every account and refuses the same account twice', () => {
    expect(issuesOf(accounts({ ...account, bank: '', holder: ' ' }))).toEqual(['bankAccounts.0.bank', 'bankAccounts.0.holder']);
    expect(issuesOf(accounts(account, { ...account, bank: 'bank contoh', number: '12345 67890' }))).toEqual([
      'bankAccounts.1.number',
    ]);
    expect(issuesOf(accounts(account, { ...account, bank: 'Bank Lain' }))).toEqual([]);
    expect(issuesOf(accounts(...Array.from({ length: 11 }, (_, i) => ({ ...account, number: `12345${i}` }))))).toEqual([
      'bankAccounts',
    ]);
  });

  it('refuses an email address or a phone number nobody could use', () => {
    expect(issuesOf({ ...profile, email: 'tagihan' })).toEqual(['email']);
    for (const phone of ['12', 'telepon kantor', '-------']) {
      expect(issuesOf({ ...profile, phone }), phone).toEqual(['phone']);
    }
  });

  it('refuses control characters and signs that turn the direction of a text around', () => {
    for (const character of ['\u0000', '\u001b', '\u0085', '\u202a', '\u202e', '\u2066', '\u2069', '\ud83d']) {
      const code = character.charCodeAt(0).toString(16);
      const text = `PT Contoh${character} Satu`;
      expect(issuesOf({ ...profile, legalName: text }), code).toEqual(['legalName']);
      expect(issuesOf(accounts({ ...account, holder: text })), code).toEqual(['bankAccounts.0.holder']);
    }
  });

  it('takes out characters without a width, which come along with pasted text', () => {
    const parse = (legalName: string) => businessProfileInputSchema.parse({ ...profile, legalName }).legalName;
    const invisible = ['\u00ad', '\u061c', '\u180e', '\u200b', '\u200c', '\u200d', '\u200e', '\u200f', '\u2060', '\ufeff'];
    for (const character of invisible) {
      const code = character.codePointAt(0)!.toString(16);
      expect(parse(`${character}PT Con${character}toh${character} ${character} Satu${character}`), code).toBe('PT Contoh Satu');
      expect(issuesOf({ ...profile, legalName: ` ${character} ` }), code).toEqual(['legalName']);
      expect(businessProfileInputSchema.parse({ ...profile, taxId: character }).taxId, code).toBeNull();
    }
    // These have a width, so they become a normal space.
    expect(parse('PT\u00a0Contoh\u2028Satu\t')).toBe('PT Contoh Satu');
  });

  it('keeps the joiner inside an emoji only', () => {
    const parse = (legalName: string) => businessProfileInputSchema.parse({ ...profile, legalName }).legalName;
    const joined = ['👨\u200d👩\u200d👧', '👩🏽\u200d💻', '🏳\ufe0f\u200d🌈', '❤\ufe0f\u200d🔥', '🤷🏻\u200d♂\ufe0f'];
    for (const emoji of joined) {
      const name = `Kopi ${emoji} Contoh`;
      expect(parse(name)).toBe(name);
    }
    expect(parse('Kopi 👩\u200d Con\u200dtoh \u200d👧 👨\u200d\u200d👩')).toBe('Kopi 👩 Contoh 👧 👨👩');
    expect(parse('👨\u200b\u200d👩')).toBe('👨\u200d👩');
  });

  it('takes names from everywhere as they are written', () => {
    const names = ["Siti Nur'aini", 'Muhammad Ma’ruf', 'I Gusti Ngurah-Rai, S.T.', 'André Müller-Lüdenscheidt', 'Nguyễn Thị Ánh'];
    names.push('Zoe\u0308 Contoh', 'محمد بن سلمان', '山田 太郎', 'Дмитрий Ёлкин', 'प्रिया शर्मा', 'PT Contoh & Rekan (Persero) Tbk.', 'Kopi ☕️ Contoh 🐜');
    for (const legalName of names) {
      expect(businessProfileInputSchema.parse({ ...profile, legalName }).legalName).toBe(legalName);
    }
  });
});
