import { describe, expect, it } from 'vitest';
import { proposalDocument, type ProposalDraft, type ProposalSnapshot } from '../business';

const line = { kind: 'jasa', billing: 'sekali' } as const;

const full: ProposalDraft = {
  title: 'Website perusahaan',
  model: 'grow',
  locale: 'id',
  units: ['creative', 'growth'],
  summary: 'Satu.\n\nDua.',
  headings: [
    { id: 'h1', title: 'Identitas', unit: 'creative' },
    { id: 'h2', title: 'Pendampingan', unit: null },
  ],
  scope: [
    { id: 's1', headingId: 'h2', text: 'Kampanye' },
    { id: 's2', headingId: 'h1', text: 'Logo' },
    { id: 's3', headingId: 'h2', text: 'Laporan' },
  ],
  exclusions: [{ id: 'e1', text: 'Foto produk' }],
  lines: [
    { ...line, id: 'l1', unit: 'creative', description: 'Desain', amount: 24_500_000 },
    { ...line, id: 'l2', unit: 'growth', kind: 'titipan', billing: 'bulanan', description: 'Anggaran iklan', amount: 5_000_000 },
    { ...line, id: 'l3', unit: null, kind: 'titipan', description: 'Domain', amount: 1_500_000 },
    { ...line, id: 'l4', unit: 'growth', billing: 'bulanan', description: 'Iklan', amount: 7_000_000 },
  ],
  milestones: [
    { id: 'm1', title: 'Desain disetujui', dueOn: null },
    { id: 'm2', title: 'Tayang', dueOn: '2027-02-01' },
  ],
  installments: [
    { id: 'i1', label: 'Uang muka', amount: 10_000_000, milestoneId: null, dueOn: null },
    { id: 'i2', label: 'Termin 2', amount: 8_000_000, milestoneId: 'm1', dueOn: null },
    { id: 'i3', label: 'Pelunasan', amount: 8_000_000, milestoneId: null, dueOn: '2027-03-31' },
  ],
  monthly: { startsOn: null, months: null, issueDay: 31 },
  assumptions: 'Teks dari klien.',
};

const documentOf = (content: Partial<ProposalDraft> = {}, locale: 'en' | 'id' = 'id') => {
  const snapshot: ProposalSnapshot = {
    number: 'PRO-2027-0007',
    versionNo: 2,
    clientName: 'PT Contoh Satu',
    sentOn: '2027-01-05',
    validUntil: '2027-01-31',
    content: { ...full, ...content },
  };
  return proposalDocument(snapshot, locale);
};

describe('proposalDocument', () => {
  it('puts a whole proposal in the words of its language', () => {
    expect(documentOf()).toEqual({
      facts: [
        { term: 'Nomor', text: 'PRO-2027-0007' },
        { term: 'Versi', text: '2' },
        { term: 'Dikirim', text: '5 Januari 2027' },
        { term: 'Berlaku sampai', text: '31 Januari 2027, pukul 24.00 WIB' },
      ],
      validUntil: { term: 'Berlaku sampai', text: '31 Januari 2027, pukul 24.00 WIB' },
      summary: 'Satu.\n\nDua.',
      scope: [
        { title: 'Identitas', items: ['Logo'] },
        { title: 'Pendampingan', items: ['Kampanye', 'Laporan'] },
      ],
      exclusions: ['Foto produk'],
      prices: [
        {
          title: 'Biaya sekali bayar',
          rows: [
            { title: 'Desain', detail: null, value: 'Rp24.500.000' },
            { title: 'Domain', detail: 'Dana titipan', value: 'Rp1.500.000' },
          ],
          total: { title: 'Total sekali bayar', detail: 'termasuk dana titipan Rp1.500.000', value: 'Rp26.000.000' },
        },
        {
          title: 'Biaya bulanan',
          rows: [
            { title: 'Anggaran iklan', detail: 'Dana titipan', value: 'Rp5.000.000' },
            { title: 'Iklan', detail: null, value: 'Rp7.000.000' },
          ],
          total: { title: 'Total per bulan', detail: 'termasuk dana titipan Rp5.000.000', value: 'Rp12.000.000' },
        },
      ],
      priceIntro:
        'Semua harga dalam rupiah. Ada biaya yang dibayar sekali dan ada yang dibayar setiap bulan. Kedua totalnya terpisah.',
      passthroughNote: expect.stringContaining('Dana titipan adalah uang yang kami teruskan'),
      installments: [
        { title: 'Uang muka', detail: 'Saat disetujui', value: 'Rp10.000.000' },
        { title: 'Termin 2', detail: 'Setelah ini selesai: Desain disetujui', value: 'Rp8.000.000' },
        { title: 'Pelunasan', detail: '31 Maret 2027', value: 'Rp8.000.000' },
      ],
      monthly: [
        { term: 'Mulai', text: 'Saat disetujui' },
        { term: 'Lama', text: 'Berjalan sampai dihentikan' },
        { term: 'Tanggal tagihan', text: 'Tanggal 31 setiap bulan. Di bulan yang lebih pendek, pada hari terakhirnya.' },
      ],
      milestones: [
        { title: 'Desain disetujui', detail: null, value: 'Tanpa tanggal pasti' },
        { title: 'Tayang', detail: null, value: '1 Februari 2027' },
      ],
      assumptions: 'Teks dari klien.',
    });
  });

  it('is empty where the proposal says nothing', () => {
    const small = documentOf(
      { summary: '', exclusions: [], lines: [full.lines[0]!], milestones: [], installments: [], assumptions: '' },
      'en',
    );
    expect(small).toMatchObject({
      summary: null,
      exclusions: [],
      passthroughNote: null,
      installments: [],
      // The terms may still be there after the last monthly line was removed.
      monthly: null,
      milestones: [],
      assumptions: null,
      priceIntro: 'All amounts are in Indonesian rupiah (Rp). The dots separate thousands.',
    });
    expect(small.prices).toEqual([
      expect.objectContaining({ title: 'One-time costs', total: { title: 'One-time total', detail: null, value: 'Rp24.500.000' } }),
    ]);
    expect(small.validUntil).toEqual({ term: 'Valid until', text: '31 January 2027, end of the day in Jakarta' });
  });

  it('names an invoice day that every month has without a rule for short months', () => {
    const { monthly } = documentOf({ monthly: { startsOn: '2027-02-01', months: 6, issueDay: 28 } }, 'en');
    expect(monthly?.map(({ text }) => text)).toEqual(['1 February 2027', '6 months', 'Day 28 of every month']);
  });
});
