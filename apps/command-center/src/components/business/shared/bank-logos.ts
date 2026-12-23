/**
 * The banks whose own logo is in `public/banks`, unchanged, as the bank uses it.
 * Sources: Wikimedia Commons and Wikipedia; Jenius and SeaBank from their own sites.
 * The logos are trademarks of the banks and only say where an account is.
 */
export type BankLogo = { name: string; src: string; ratio: number };

const bank = (name: string, file: string, ratio: number, ...aliases: string[]) => ({
  logo: { name, src: `/banks/${file}`, ratio } satisfies BankLogo,
  keys: [name, ...aliases].map(keyOf),
});

const BANKS = [
  bank('BCA', 'bca.svg', 3.19, 'Bank Central Asia'),
  bank('Bank Mandiri', 'mandiri.svg', 3.44),
  bank('BNI', 'bni.svg', 3.45, 'Bank Negara Indonesia', 'BNI 46'),
  bank('BRI', 'bri.svg', 2.67, 'Bank Rakyat Indonesia'),
  bank('BSI', 'bsi.svg', 3.61, 'Bank Syariah Indonesia'),
  bank('BTN', 'btn.svg', 1.79, 'Bank Tabungan Negara'),
  bank('CIMB Niaga', 'cimb.svg', 6.54, 'CIMB'),
  bank('Danamon', 'danamon.png', 2.6, 'Bank Danamon Indonesia'),
  bank('Permata Bank', 'permata.svg', 4.03, 'PermataBank'),
  bank('OCBC', 'ocbc.svg', 3.7, 'OCBC NISP', 'OCBC Indonesia'),
  bank('Maybank', 'maybank.svg', 4.7, 'Maybank Indonesia'),
  bank('Panin Bank', 'panin.svg', 8.06, 'PaninBank', 'Pan Indonesia'),
  bank('Bank Mega', 'mega.svg', 1.71),
  bank('Bank Jago', 'jago.svg', 2.37),
  bank('SeaBank', 'seabank.svg', 3.11, 'SeaBank Indonesia', 'Sea Bank'),
  bank('Jenius', 'jenius.svg', 3.8, 'Jenius BTPN', 'Jenius SMBC'),
  bank('SMBC Indonesia', 'smbc.svg', 2.25, 'SMBC', 'BTPN', 'SMBCI'),
  bank('blu by BCA Digital', 'blu.svg', 6.17, 'blu', 'BCA Digital', 'Bank Digital BCA', 'blu BCA'),
  bank('BCA Syariah', 'bcasyariah.svg', 5.82),
  bank('Allo Bank', 'allo.svg', 4.66, 'Allo Bank Indonesia'),
  bank('Superbank', 'superbank.svg', 6.33, 'Super Bank', 'Superbank Indonesia'),
  bank('Bank Neo Commerce', 'neo.png', 2.16, 'BNC', 'Neobank'),
  bank('Bank Raya', 'raya.svg', 1.84, 'Bank Raya Indonesia'),
  bank('hibank', 'hibank.svg', 2, 'hibank Indonesia'),
  bank('KB Bank', 'kb.png', 5.58, 'KB Bukopin', 'Bukopin', 'KB Bank Indonesia'),
  bank('Bank Sinarmas', 'sinarmas.png', 4.19),
  bank('Bank Muamalat', 'muamalat.svg', 5.73, 'Bank Muamalat Indonesia'),
  bank('UOB', 'uob.svg', 3.54, 'UOB Indonesia'),
  bank('HSBC', 'hsbc.svg', 3.7, 'HSBC Indonesia'),
  bank('DBS', 'dbs.svg', 3.35, 'DBS Indonesia', 'digibank', 'digibank by DBS'),
  bank('Bank Jakarta', 'jakarta.svg', 3.88, 'Bank DKI', 'Bank DKI Jakarta'),
  bank('bank bjb', 'bjb.svg', 1.8, 'BJB', 'Bank Jabar Banten'),
  bank('Bank Jateng', 'jateng.svg', 2.17, 'BPD Jateng', 'BPD Jawa Tengah'),
  bank('Bank Jatim', 'jatim.svg', 4.33, 'BPD Jatim', 'BPD Jawa Timur'),
];

export const BANK_NAMES = BANKS.map(({ logo }) => logo.name);

/** "PT Bank Mandiri (Persero) Tbk" and "mandiri" are one bank. */
function keyOf(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(pt|bank|persero|tbk)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const BRANCH = /^(kc|kcp|kcu|kk|cabang|cab|unit|branch)\b/;

/**
 * The logo that belongs to a bank as someone typed it, or none.
 * Words that are left over must name a branch: "Mandiri Taspen" is another bank than "Mandiri".
 */
export function bankLogoOf(typed: string): BankLogo | null {
  const isBank = (part: string, key: string) =>
    part === key || (part.startsWith(`${key} `) && BRANCH.test(part.slice(key.length + 1)));
  const whole = keyOf(typed);
  // "Bank Central Asia (BCA)", "BCA - KCP Sudirman"
  const parts = typed.split(/[()/,]|\s[-–]\s/).map(keyOf).filter(Boolean);
  const found = BANKS.find(
    ({ keys }) =>
      keys.some((key) => isBank(whole, key)) ||
      (parts.some((part) => keys.some((key) => isBank(part, key))) &&
        parts.every((part) => BRANCH.test(part) || keys.some((key) => isBank(part, key)))),
  );
  return found?.logo ?? null;
}
