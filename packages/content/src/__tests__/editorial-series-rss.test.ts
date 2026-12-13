import { describe, expect, it } from 'vitest';
import {
  COVER_ASSET_MANIFEST,
  EDITORIAL_SERIES,
  INSIGHT_CATEGORIES,
  buildArticleGuid,
  getEditorialSeriesLabel,
  isInsightCategory,
  normalizeArticleTags,
  resolveCoverAsset,
  resolveCoverKeyForSeries,
  resolveEditorialSeries,
  serializeInsightsRss,
} from '../index';

describe('editorial series & cover registry (Track 06 F01)', () => {
  it('keeps the 5 browsing categories intact, including field-notes', () => {
    expect(INSIGHT_CATEGORIES.map((c) => c.slug)).toEqual([
      'strategy',
      'design',
      'engineering',
      'growth',
      'field-notes',
    ]);
    expect(isInsightCategory('field-notes')).toBe(true);
  });

  it('Notes From Work tagged AI still resolves notes-from-work cover (tags never override cover)', () => {
    const tags = normalizeArticleTags(['AI', 'Engineering', 'ai']);
    expect(tags).toEqual(['ai', 'engineering']);
    const coverKey = resolveCoverKeyForSeries('notes-from-work');
    expect(coverKey).toBe('notes-from-work:v1');
    const asset = resolveCoverAsset({ seriesKey: 'notes-from-work' });
    expect(asset.coverKey).toBe('notes-from-work:v1');
    expect(asset.cardWebp.path).toBe('/images/insights/series/notes-from-work/v1/card-640x360.webp');
  });

  it('AI series article without tags resolves ai cover', () => {
    expect(normalizeArticleTags([])).toEqual([]);
    expect(resolveCoverKeyForSeries('ai')).toBe('ai:v1');
    expect(resolveCoverAsset({ seriesKey: 'ai' }).socialJpeg.path).toBe(
      '/images/insights/series/ai/v1/social-1200x630.jpg',
    );
  });

  it('legacy or unknown seriesKey falls back strictly to insights-default without guessing from title', () => {
    expect(resolveEditorialSeries(undefined).key).toBe('insights-default');
    expect(resolveEditorialSeries(null).key).toBe('insights-default');
    expect(resolveEditorialSeries('').key).toBe('insights-default');
    expect(resolveEditorialSeries('unknown-rubric').key).toBe('insights-default');
    expect(resolveCoverAsset({ seriesKey: undefined }).coverKey).toBe('insights-default:v1');
  });

  it('preserves explicit immutable coverKey from snapshot even when resolving', () => {
    const asset = resolveCoverAsset({ coverKey: 'ai:v1', seriesKey: 'notes-from-work' });
    expect(asset.coverKey).toBe('ai:v1');
    expect(COVER_ASSET_MANIFEST['ai:v1'].heroWebp.width).toBe(1280);
  });

  it('provides EN and ID labels and alt text for every series', () => {
    expect(EDITORIAL_SERIES).toHaveLength(3);
    expect(getEditorialSeriesLabel('notes-from-work', 'en')).toBe('Notes From Work');
    expect(getEditorialSeriesLabel('notes-from-work', 'id')).toBe('Catatan Kerja');
    expect(getEditorialSeriesLabel('ai', 'en')).toBe('AI');
    expect(getEditorialSeriesLabel('ai', 'id')).toBe('AI');
    for (const entry of Object.values(COVER_ASSET_MANIFEST)) {
      expect(entry.alt.en.length).toBeGreaterThan(20);
      expect(entry.alt.id.length).toBeGreaterThan(20);
    }
  });
});

describe('RSS 2.0 serializer (Track 06 F01/F04)', () => {
  it('renders valid empty XML feed with namespaces and self link', () => {
    const xml = serializeInsightsRss({ locale: 'en', items: [] });
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain('xmlns:dc="http://purl.org/dc/elements/1.1/"');
    expect(xml).toContain('xmlns:media="http://search.yahoo.com/mrss/"');
    expect(xml).toContain('href="https://colonyhub.id/insights/feed.xml"');
    expect(xml).not.toContain('<item>');
  });

  it('matches plan EN/ID fixture contract with dc:creator, stable article-ID GUID, media:thumbnail, and XML escaping', () => {
    const enXml = serializeInsightsRss({
      locale: 'en',
      items: [
        {
          articleId: '11111111-1111-4111-8111-111111111111',
          locale: 'en',
          slug: 'reading-a-proof',
          title: 'Reading a proof & "quoting" <tags>',
          dek: 'Notes from work on reviewing proofs — UTF-8 café.',
          authorName: 'Editor EN',
          categoryName: 'Design',
          seriesKey: 'notes-from-work',
          coverKey: 'notes-from-work:v1',
          publishedAt: '2026-12-14T02:00:00.000Z',
        },
      ],
    });
    expect(enXml).toContain('<title>Reading a proof &amp; &quot;quoting&quot; &lt;tags&gt;</title>');
    expect(enXml).toContain('<link>https://colonyhub.id/insights/reading-a-proof</link>');
    expect(enXml).toContain(
      `<guid isPermaLink="false">${buildArticleGuid('11111111-1111-4111-8111-111111111111')}</guid>`,
    );
    expect(enXml).toContain('<dc:creator>Editor EN</dc:creator>');
    expect(enXml).toContain(
      '<media:thumbnail url="https://colonyhub.id/images/insights/series/notes-from-work/v1/social-1200x630.jpg" width="1200" height="630" />',
    );
    expect(enXml).toContain('UTF-8 café');

    const idXml = serializeInsightsRss({
      locale: 'id',
      items: [
        {
          articleId: '22222222-2222-4222-8222-222222222222',
          locale: 'id',
          slug: 'membaca-proof',
          title: 'Membaca lembar proof',
          dek: 'Ringkasan catatan kerja.',
          authorName: 'Editor ID',
          categoryName: 'Desain',
          seriesKey: 'notes-from-work',
          coverKey: 'notes-from-work:v1',
          publishedAt: '2026-12-14T02:00:00.000Z',
        },
      ],
    });
    expect(idXml).toContain('<link>https://colonyhub.id/id/insights/membaca-proof</link>');
    expect(idXml).toContain('<guid isPermaLink="false">urn:colonyhub:article:22222222-2222-4222-8222-222222222222</guid>');
    expect(idXml).toContain('<dc:creator>Editor ID</dc:creator>');
    expect(idXml).toContain('href="https://colonyhub.id/id/insights/feed.xml"');
  });

  it('enforces the 20-item RSS limit even when given 21 items', () => {
    const items = Array.from({ length: 21 }, (_, idx) => ({
      articleId: `00000000-0000-4000-8000-${String(idx + 1).padStart(12, '0')}`,
      locale: 'en' as const,
      slug: `article-${idx + 1}`,
      title: `Article ${idx + 1}`,
      dek: `Summary ${idx + 1}`,
      authorName: 'Editor EN',
      categoryName: 'Engineering',
      seriesKey: 'ai' as const,
      publishedAt: '2026-12-14T02:00:00.000Z',
    }));
    const xml = serializeInsightsRss({ locale: 'en', items });
    expect(xml.match(/<item>/g)).toHaveLength(20);
    expect(xml).not.toContain('article-21');
  });
});
