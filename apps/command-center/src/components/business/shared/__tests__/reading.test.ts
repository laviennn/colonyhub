import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createReading, listAnswer } from '../reading';

const fetchMock = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const URL = '/api/business/contoh';
const settled = (reading: ReturnType<typeof createReading<unknown>>) =>
  vi.waitFor(() => expect(reading.getState().loading).toBe(false));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('keeps older data while it reads again and after that failed, and says which it is', async () => {
  const reading = createReading<string>();
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 'lama' }));
  reading.load(URL, {});
  expect(reading.getState()).toMatchObject({ data: null, loading: true });
  await settled(reading);
  expect(reading.getState()).toMatchObject({ data: 'lama', error: null });

  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  reading.load(URL, {});
  expect(reading.getState()).toMatchObject({ data: 'lama', loading: true });
  await settled(reading);
  expect(reading.getState()).toMatchObject({ data: 'lama', error: { status: 0 } });
});

it('never shows the data of another address', async () => {
  const reading = createReading<string>();
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 'satu' }));
  reading.load(URL, {});
  await settled(reading);
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  reading.load(`${URL}/dua`, {});
  expect(reading.getState().data).toBeNull();
  await settled(reading);
});

it('ignores an answer that comes after a newer question', async () => {
  const reading = createReading<string>();
  let answerFirst!: (response: Response) => void;
  fetchMock.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)));
  reading.load(URL, { q: 'a' });
  await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 'kedua' }));
  reading.load(URL, { q: 'ab' });
  await settled(reading);
  answerFirst(json(200, { ok: true, value: 'pertama' }));
  await Promise.resolve();
  expect(reading.getState()).toMatchObject({ data: 'kedua', filters: { q: 'ab' } });
});

it('tells which filters the rows answer, not which were chosen', async () => {
  const initial = { items: ['klien aktif'], limitReached: false };
  const none = { q: '', inactive: '' };
  const chosen = { q: '', inactive: '12' };
  const reading = createReading<typeof initial>();
  expect(listAnswer(initial, none, true, reading.getState())).toEqual({ ...initial, shown: none });

  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: { items: ['diam'], limitReached: false } }));
  reading.load(URL, chosen);
  expect(listAnswer(initial, none, true, reading.getState())).toEqual({ ...initial, shown: none });
  await settled(reading);
  expect(listAnswer(initial, none, true, reading.getState())).toMatchObject({ items: ['diam'], shown: chosen });

  // Another filter is chosen: until its answer is there, the rows still belong to the old one.
  fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: { items: [], limitReached: false } }));
  reading.load(URL, { q: '', inactive: '', stage: 'klien' });
  expect(listAnswer(initial, none, true, reading.getState())).toMatchObject({ items: ['diam'], shown: chosen });
  // Without any filter the rows come with the page.
  expect(listAnswer(initial, none, false, reading.getState())).toEqual({ ...initial, shown: none });
});
