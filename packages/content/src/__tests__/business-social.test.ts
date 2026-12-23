import { describe, expect, it } from 'vitest';
import {
  campaignInputSchema,
  canMoveContent,
  canMovePlacement,
  contentCalendar,
  contentItemInputSchema,
  contentMoveNeedsConfirm,
  contentReviewRequestSchema,
  kolInputSchema,
  normalizeHandle,
  placementInputSchema,
  placementResultSchema,
  type z,
} from '../business';

const ID = '7f1d3a52-0c1b-4c53-9a35-2f3f5e0f8a11';
const item = { clientId: ID, channel: 'instagram', format: 'reels', title: 'Proses produksi' };
const kol = { name: 'Kreator Contoh', platforms: [], niches: [] };
const result = { metric: 'Tayangan', value: '12.400', source: 'Insight Instagram, tangkapan layar KOL', recordedOn: '2027-01-08' };

/** The fields a schema complains about; empty when it accepts the value. */
function refused(schema: z.ZodTypeAny, value: unknown): string[] {
  const parsed = schema.safeParse(value);
  return parsed.success ? [] : parsed.error.issues.map(({ path }) => path.join('.'));
}

describe('content', () => {
  it('goes from an idea to being live, and only skips the client with a confirmation', () => {
    expect(canMoveContent('dikerjakan', 'dijadwalkan')).toBe(true);
    expect(contentMoveNeedsConfirm('dikerjakan', 'dijadwalkan')).toBe(true);
    expect(contentMoveNeedsConfirm('menunggu_klien', 'disetujui')).toBe(true);
    expect(contentMoveNeedsConfirm('disetujui', 'dijadwalkan')).toBe(false);
    expect(contentMoveNeedsConfirm('menunggu_klien', 'dikerjakan')).toBe(false);
    expect(canMoveContent('ide', 'tayang')).toBe(false);
    // Back to "approved" would hide that the client was skipped.
    expect(canMoveContent('dijadwalkan', 'disetujui')).toBe(false);
    expect(canMoveContent('tayang', 'batal')).toBe(false);
    expect(canMoveContent('batal', 'ide')).toBe(false);
  });

  it('needs a link once it is live and a date once it is scheduled', () => {
    expect(refused(contentItemInputSchema, item)).toEqual([]);
    expect(refused(contentItemInputSchema, { ...item, status: 'tayang', plannedOn: '2027-01-08' })).toEqual(['publishedUrl']);
    expect(refused(contentItemInputSchema, { ...item, status: 'dijadwalkan' })).toEqual(['plannedOn']);
    expect(refused(contentItemInputSchema, { ...item, plannedTime: '24:00' })).toEqual(['plannedTime']);
    expect(refused(contentItemInputSchema, { ...item, assetUrl: 'http://contoh.test' })).toEqual(['assetUrl']);
    expect(contentItemInputSchema.parse({ ...item, plannedTime: '', caption: '' })).toMatchObject({ plannedTime: null, caption: null });
  });

  it('asks the client about 1 to 40 different items', () => {
    const ids = (count: number) => Array.from({ length: count }, (_, n) => ID.slice(0, -2) + String(n).padStart(2, '0'));
    expect(refused(contentReviewRequestSchema, { clientId: ID, itemIds: ids(40) })).toEqual([]);
    for (const itemIds of [[], ids(41), [ID, ID.toUpperCase()]]) {
      expect(refused(contentReviewRequestSchema, { clientId: ID, itemIds })).toEqual(['itemIds']);
    }
  });

  it('shows weeks from Monday and keeps what has no date apart', () => {
    const items = [
      { id: 'a', plannedOn: '2027-01-05' },
      { id: 'b', plannedOn: null },
      { id: 'c', plannedOn: '2027-01-31' },
    ];
    const { weeks, unplanned } = contentCalendar('2027-01', items);
    expect(weeks).toHaveLength(5);
    expect(weeks.every((week) => week.length === 7)).toBe(true);
    expect(weeks[0]![0]).toEqual({ date: '2026-12-28', inMonth: false, items: [] });
    expect(weeks[1]![1]).toEqual({ date: '2027-01-05', inMonth: true, items: [items[0]] });
    expect(weeks[4]![6]).toMatchObject({ date: '2027-01-31', items: [items[2]] });
    expect(unplanned).toEqual([items[1]]);
  });
});

describe('creators', () => {
  it.each([
    ['instagram', '@Nama ', 'nama'],
    ['instagram', 'https://instagram.com/Contoh.ID/', 'contoh.id'],
    ['instagram', 'www.instagram.com/contoh.id?igsh=abc', 'contoh.id'],
    ['tiktok', 'https://www.tiktok.com/@Contoh/video/123', 'contoh'],
    ['youtube', 'https://youtube.com/c/Contoh', 'contoh'],
    ['youtube', 'https://youtube.com/channel/UCabcdefghijklmnopqrstuV', 'UCabcdefghijklmnopqrstuV'],
    ['linkedin', 'https://linkedin.com/in/contoh-satu/', 'contoh-satu'],
  ])('reads a handle on %s from %s', (platform, input, handle) => {
    expect(normalizeHandle(platform, input)).toBe(handle);
    expect(normalizeHandle(platform, handle)).toBe(handle);
  });

  it('stores followers together with the day they were counted', () => {
    const account = { platform: 'instagram', handle: '@Contoh' };
    const withAccount = (more: object) => ({ ...kol, platforms: [{ ...account, ...more }] });
    expect(refused(kolInputSchema, withAccount({ followers: 12_400 }))).toEqual(['platforms.0.followersAsOf']);
    expect(refused(kolInputSchema, withAccount({ followers: 12_400, followersAsOf: '2027-01-05' }))).toEqual([]);
    expect(kolInputSchema.parse(withAccount({})).platforms).toEqual([
      { platform: 'instagram', handle: 'contoh', followers: null, followersAsOf: null },
    ]);
    expect(refused(kolInputSchema, withAccount({ handle: 'dua kata' }))).toEqual(['platforms.0.handle']);
    expect(refused(kolInputSchema, { ...kol, platforms: [account, { ...account, handle: 'contoh' }] })).toEqual(['platforms.1.handle']);
  });

  it('gives every rate the day it starts, and leaves rates out when they were not sent', () => {
    expect(refused(kolInputSchema, { ...kol, rates: [{ label: '1 Reels', amount: 1_000_000 }] })).toEqual(['rates.0.validFrom']);
    expect(kolInputSchema.parse(kol).rates).toBeUndefined();
    expect(kolInputSchema.parse({ ...kol, niches: ['Kuliner', ' kuliner'] }).niches).toEqual(['kuliner']);
  });

  it('refuses a result without a source', () => {
    expect(refused(placementResultSchema, result)).toEqual([]);
    for (const source of ['', undefined]) expect(refused(placementResultSchema, { ...result, source })).toEqual(['source']);
  });

  it('pays a fee once, after the work is live', () => {
    expect(canMovePlacement('tayang', 'dibayar')).toBe(true);
    expect(canMovePlacement('disepakati', 'dibayar')).toBe(false);
    expect(canMovePlacement('dibayar', 'batal')).toBe(false);
    expect(canMovePlacement('batal', 'ditawarkan')).toBe(false);
    expect(refused(placementInputSchema, { campaignId: ID, kolId: ID, deliverable: '1 Reels', agreedFee: -1 })).toEqual(['agreedFee']);
  });

  it('refuses a campaign that ends before it starts', () => {
    const campaign = { clientId: ID, name: 'Peluncuran', fund: 'titipan', startsOn: '2027-02-01', endsOn: '2027-01-01' };
    expect(refused(campaignInputSchema, campaign)).toEqual(['endsOn']);
  });
});
