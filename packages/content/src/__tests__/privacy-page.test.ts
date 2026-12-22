import { describe, expect, it } from 'vitest';
import { getPublicPagesContent, type Locale } from '../index';

const page = (locale: Locale) => getPublicPagesContent(locale).privacyPage;
const section = (locale: Locale, number: number) =>
  page(locale).sections.find((s) => s.heading.startsWith(`${number}. `))!.body;
const paragraphs = (locale: Locale, number: number) => section(locale, number).split('\n\n');

describe('privacy page', () => {
  it('keeps the same seven numbered sections in both languages', () => {
    for (const locale of ['en', 'id'] as const) {
      expect(page(locale).sections.map((s) => Number.parseInt(s.heading, 10))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    }
  });

  it('splits the long sections into the same paragraphs in both languages', () => {
    for (const locale of ['en', 'id'] as const) {
      expect([1, 2, 3, 4, 5, 6, 7].map((n) => paragraphs(locale, n).length)).toEqual([1, 5, 1, 3, 1, 5, 1]);
      for (const { body } of page(locale).sections) {
        for (const text of body.split('\n\n')) expect(text).toBe(text.trim());
      }
    }
  });

  it('says which internal records exist and what the client review page records', () => {
    expect(section('en', 2)).toMatch(/leads and clients.*proof of payment.*freelancers.*last sign-in.*creators.*fees paid.*review link.*no analytics.*your name, your decision, the time/s);
    expect(section('id', 2)).toMatch(/calon klien dan klien.*bukti pembayaran.*freelancer.*terakhir masuk.*kreator.*honor.*tautan tinjauan.*tidak memuat pelacak.*nama Anda, keputusan Anda, waktunya/si);
  });

  it('names every provider, and Resend only as conditional', () => {
    for (const locale of ['en', 'id'] as const) {
      for (const provider of ['Supabase', 'Vercel Blob', 'Google Analytics 4', 'Meta Pixel', 'Resend']) {
        expect(section(locale, 4)).toContain(provider);
      }
    }
    expect(section('en', 4)).toMatch(/If we turn on[^.]*Resend/);
    expect(section('id', 4)).toMatch(/Jika[^.]*diaktifkan[^.]*Resend/);
  });

  it('limits usage-only data to the tracking products, not their companies', () => {
    expect(section('en', 4)).toContain('Google Analytics, Google Tag Manager, and Meta Pixel receive only website usage data');
    expect(section('id', 4)).toContain('Google Analytics, Google Tag Manager, dan Meta Pixel hanya menerima data penggunaan situs');
  });

  it('says what stays after a lead or client is anonymized', () => {
    const [en, id] = [paragraphs('en', 6)[2], paragraphs('id', 6)[2]];
    expect(en).toMatch(/offered, agreed, or billed.*client's name.*address.*tax number.*approved proposal.*also stay.*never approved, we remove/);
    expect(id).toMatch(/ditawarkan, disepakati, atau ditagih.*nama.*alamat.*NPWP.*disetujui.*tetap tersimpan.*tidak pernah disetujui.*kami hapus/);
    expect(paragraphs('en', 6)[1]).toContain('active or paused');
    expect(paragraphs('id', 6)[1]).toContain('berjalan atau dijeda');
  });

  it('says what goes and what stays for creators, only when a record is anonymized', () => {
    expect(paragraphs('en', 6)[3]).toMatch(/^When we anonymize a creator's record.*city, follower counts.*links to their posts.*results stay, without the name\. Fees already paid stay.*payment proof can still show the name/);
    expect(paragraphs('id', 6)[3]).toMatch(/^Saat menganonimkan data kreator.*kota, jumlah pengikut.*tautan unggahan.*tetap tersimpan tanpa nama\. Honor yang sudah dibayar.*bukti pembayarannya masih bisa memuat nama/);
  });

  it('gives 12 months for lost leads as the only retention number', () => {
    expect(section('en', 6).match(/\d+ \w+/g)).toEqual(['12 months']);
    expect(section('id', 6).match(/\d+ \w+/g)).toEqual(['12 bulan']);
    expect(section('en', 6)).toContain('as long as regulations require');
    expect(section('id', 6)).toContain('selama diwajibkan peraturan');
  });

  it('uses no em dash', () => {
    for (const locale of ['en', 'id'] as const) {
      expect(JSON.stringify(page(locale))).not.toContain('\u2014');
    }
  });
});
