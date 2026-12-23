import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createSender } from '../../shared/requests';
import { createLinkMaker, reviewUrl } from '../link-maker';

const SEND = '/api/business/proposals/p1/send';
const REISSUE = '/api/business/review-links/l1/reissue';
const fetchMock = vi.fn<typeof fetch>();
const ok = (rawToken: string | null) =>
  new Response(JSON.stringify({ ok: true, value: { linkId: 'l1', rawToken } }), { status: 200 });
const refused = (code: string) => new Response(JSON.stringify({ ok: false, code, error: 'Declined.' }), { status: 422 });
const calls = () =>
  fetchMock.mock.calls.map(([url, init]) => ({ url, ...(JSON.parse(String(init!.body)) as { operationId: string }) }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

const sending = () => createLinkMaker(createSender(), { proposalId: 'p1', revision: 3 });

it('sends once and hands over the token', async () => {
  fetchMock.mockResolvedValueOnce(ok('token'));
  expect(await sending()()).toEqual({ ok: true, value: { linkId: 'l1', rawToken: 'token' } });
  expect(calls()).toEqual([{ url: SEND, expectedRevision: 3, operationId: expect.any(String) }]);
});

it('after a lost answer asks again with the same id, and replaces the link nobody saw', async () => {
  const make = sending();
  fetchMock.mockRejectedValueOnce(new TypeError('offline'));
  expect(await make()).toMatchObject({ ok: false, status: 0 });
  fetchMock.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok('baru'));
  expect(await make()).toMatchObject({ ok: true, value: { rawToken: 'baru' } });
  const [first, second, third] = calls();
  expect([first!.url, second!.url, third!.url]).toEqual([SEND, SEND, REISSUE]);
  expect(second!.operationId).toBe(first!.operationId);
  expect(third!.operationId).not.toBe(first!.operationId);
});

it('sends a deliverable with the review point it is for', async () => {
  fetchMock.mockResolvedValueOnce(ok('token'));
  await createLinkMaker(createSender(), { deliverableId: 'd1', revision: 2, reviewPointId: 'r1' })();
  const url = '/api/business/deliverables/d1/request-review';
  expect(calls()).toEqual([{ url, expectedRevision: 2, reviewPointId: 'r1', operationId: expect.any(String) }]);
});

it('sends for the first time when the lost request never arrived', async () => {
  const make = sending();
  fetchMock.mockRejectedValueOnce(new TypeError('offline')).mockResolvedValueOnce(ok('token'));
  await make();
  expect(await make()).toMatchObject({ ok: true, value: { rawToken: 'token' } });
  expect(fetchMock).toHaveBeenCalledTimes(2);
});

it('never sends the proposal again when only the new link got lost', async () => {
  const make = sending();
  fetchMock.mockResolvedValueOnce(ok(null)).mockRejectedValueOnce(new TypeError('offline'));
  expect(await make()).toMatchObject({ ok: false });
  // The server did make it, so the same id brings no token, and one more link is needed.
  fetchMock.mockResolvedValueOnce(ok(null)).mockResolvedValueOnce(ok('terakhir'));
  expect(await make()).toMatchObject({ ok: true, value: { rawToken: 'terakhir' } });
  const urls = calls().map(({ url }) => url);
  expect(urls).toEqual([SEND, REISSUE, REISSUE, REISSUE]);
  const ids = calls().map(({ operationId }) => operationId);
  expect(ids[2]).toBe(ids[1]);
  expect(ids[3]).not.toBe(ids[2]);
});

it('makes a new link for a proposal that was sent earlier, and passes on a refusal', async () => {
  const make = createLinkMaker(createSender(), { linkId: 'l1' });
  fetchMock.mockResolvedValueOnce(refused('link_decided'));
  expect(await make()).toMatchObject({ ok: false, code: 'link_decided' });
  fetchMock.mockResolvedValueOnce(ok('token'));
  expect(await make()).toMatchObject({ ok: true, value: { rawToken: 'token' } });
  expect(calls().every(({ url }) => url === REISSUE)).toBe(true);
});

it('puts the token in the address of the public site', () => {
  expect(reviewUrl('https://contoh.test', 'abc-_1')).toBe('https://contoh.test/review/abc-_1');
});
