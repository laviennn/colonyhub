import { describe, expect, it } from 'vitest';
import { getPublicPagesContent, type Locale } from '../index';

const page = (locale: Locale) => getPublicPagesContent(locale).privacyPage;
const section = (locale: Locale, number: number) =>
  page(locale).sections.find((s) => s.heading.startsWith(`${number}. `))!.body;

describe('privacy page', () => {
  it('keeps the same seven numbered sections in both languages', () => {
    for (const locale of ['en', 'id'] as const) {
      expect(page(locale).sections.map((s) => Number.parseInt(s.heading, 10))).toEqual([1, 2, 3, 4, 5, 6, 7]);
    }
  });

  it('says which internal records exist and what the client review page records', () => {
    expect(section('en', 2)).toMatch(/leads and clients.*freelancers.*creators.*review link.*no analytics.*your name, your decision, the time/);
    expect(section('id', 2)).toMatch(/calon klien dan klien.*freelancer.*kreator.*tautan tinjauan.*tidak memuat pelacak.*nama, keputusan, waktu/);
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
