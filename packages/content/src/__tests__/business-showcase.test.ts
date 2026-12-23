import { describe, expect, it } from 'vitest';
import {
  portfolioProblems,
  reportContentSchema,
  reportDraftSchema,
  reportReadingMinutes,
  slugOf,
  testimonialSubmissionSchema,
  type PortfolioDraft,
  type ReportContent,
} from '../business';

const words = (count: number) => Array(count).fill('kata').join(' ');
const content = (overrides: Partial<ReportContent> = {}): ReportContent => ({
  metrics: [{ label: 'Pengunjung', value: '1.200', previous: '900', source: 'GA4, 1 sampai 31 Januari 2027' }],
  result: 'Pengunjung naik.',
  cause: 'Artikel baru.',
  nextSteps: ['Tulis dua artikel lagi'],
  ...overrides,
});

describe('reports', () => {
  it('need a result, a cause, a next step and a source for each number, but a draft does not', () => {
    expect(reportContentSchema.safeParse(content()).success).toBe(true);
    const metric = content().metrics[0]!;
    for (const [missing, path] of [
      [{ result: '  ' }, 'result'],
      [{ cause: '' }, 'cause'],
      [{ nextSteps: [] }, 'nextSteps'],
      [{ metrics: [{ ...metric, source: ' ' }] }, 'metrics.0.source'],
    ] as const) {
      const input = content(missing as unknown as Partial<ReportContent>);
      expect(reportContentSchema.safeParse(input).error?.issues.map((issue) => issue.path.join('.'))).toEqual([path]);
      expect(reportDraftSchema.safeParse(input).success).toBe(true);
    }
  });

  it('take a minute per 200 words, rounded up', () => {
    const empty = { metrics: [], result: '', cause: '', nextSteps: [] };
    expect(reportReadingMinutes({ ...empty, result: words(1000) })).toBe(5);
    expect(reportReadingMinutes({ ...empty, result: words(1000), nextSteps: ['kata'] })).toBe(6);
    expect(reportReadingMinutes(content())).toBe(1);
  });
});

describe('portfolio', () => {
  const text = { title: 'Judul', summary: 'Ringkas', challenge: 'a', approach: 'b', execution: 'c', outcomes: [{ text: 'Naik', source: 'GA4' }] };
  const image = { fileId: '3f0d7e52-6d0f-4c0e-9c5b-1b8f6a1f0c11', src: 'https://a.test/x.jpg', width: 1600, height: 900, alt: { en: 'A', id: 'A' } };
  const draft = (overrides: Partial<PortfolioDraft> = {}): PortfolioDraft => ({
    slug: 'work-abc123',
    kind: 'client',
    clientName: 'PT Contoh Satu',
    year: 2027,
    serviceSlugs: ['creative'],
    heroImage: image,
    gallery: [],
    body: { en: text, id: text },
    ...overrides,
  });

  it('says what is missing, and where', () => {
    expect(portfolioProblems(draft())).toBeNull();
    expect(portfolioProblems(draft({ body: { en: { ...text, approach: '' }, id: text } }))).toMatchObject({
      code: 'locale_incomplete',
      issues: { 'body.en.approach': 'Wajib diisi.' },
    });
    const noSource = { ...text, outcomes: [{ text: 'Naik', source: '' }] };
    expect(portfolioProblems(draft({ body: { en: noSource, id: text } }))?.code).toBe('outcome_source_missing');
    expect(portfolioProblems(draft({ body: { en: { ...text, outcomes: [] }, id: text } }))?.code).toBe('locale_incomplete');
    expect(portfolioProblems(draft({ heroImage: null }))).toMatchObject({ code: 'image_missing', issues: { heroImage: expect.any(String) } });
    expect(portfolioProblems(draft({ gallery: [{ ...image, fileId: null, src: '' }] }))).toEqual({
      code: 'image_missing',
      issues: { 'gallery.0': 'Unggah ulang gambar ini.' },
    });
    expect(portfolioProblems(draft({ serviceSlugs: [] }))?.code).toBe('portfolio_incomplete');
  });

  it('makes an address from a title', () => {
    expect(slugOf('Peluncuran Kafé “Pagi”, 2027!')).toBe('peluncuran-kafe-pagi-2027');
    expect(slugOf('???')).toBe('work');
  });
});

describe('testimonials', () => {
  it('need consent, a name and 20 to 600 characters', () => {
    const quote = 'x'.repeat(20);
    const input = { quote, personName: 'Budi Contoh', personRole: '', consent: true };
    expect(testimonialSubmissionSchema.parse(input)).toEqual({ ...input, personRole: null });
    expect(testimonialSubmissionSchema.safeParse({ ...input, quote: 'x'.repeat(600) }).success).toBe(true);
    for (const bad of [{ consent: false }, { consent: undefined }, { personName: ' ' }, { quote: 'x'.repeat(19) }, { quote: 'x'.repeat(601) }]) {
      expect(testimonialSubmissionSchema.safeParse({ ...input, ...bad }).success).toBe(false);
    }
  });
});
