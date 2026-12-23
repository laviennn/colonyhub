import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createSender, readBusiness } from '../requests';

const fetchMock = vi.fn<typeof fetch>();
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const sent = (index: number) => JSON.parse(String(fetchMock.mock.calls[index]![1]!.body));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('createSender', () => {
  const save = { method: 'POST' as const, url: '/api/business/contoh', body: { input: { name: 'Contoh' } } };

  it('repeats the operation id while the same request has not succeeded', async () => {
    const send = createSender();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    expect(await send(save)).toMatchObject({ ok: false, status: 0, code: 'offline' });
    fetchMock.mockResolvedValueOnce(json(500, { ok: false, code: 'unexpected', error: 'Galat', correlationId: 'k-1' }));
    expect(await send(save)).toMatchObject({ ok: false, status: 500, message: 'Galat', correlationId: 'k-1' });
    fetchMock.mockResolvedValueOnce(json(201, { ok: true, value: { id: '1' } }));
    expect(await send(save)).toEqual({ ok: true, value: { id: '1' } });

    expect(sent(0).operationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent(1)).toEqual(sent(0));
    expect(sent(2)).toEqual(sent(0));
  });

  it('makes a new one after a success, and when what is sent has changed', async () => {
    const send = createSender();
    fetchMock.mockImplementation(async () => json(200, { ok: true, value: null }));
    await send(save);
    await send(save);
    expect(sent(1).operationId).not.toBe(sent(0).operationId);

    fetchMock.mockImplementation(async () => json(422, { ok: false, code: 'x', error: 'Tidak bisa' }));
    await send(save);
    await send({ ...save, body: { input: { name: 'Lain' } } });
    await send({ ...save, url: '/api/business/lain', body: { input: { name: 'Lain' } } });
    expect(new Set([2, 3, 4].map((index) => sent(index).operationId)).size).toBe(3);
  });

  it.each([
    ['no answer', () => Promise.reject(new TypeError('offline'))],
    ['a server error', async () => json(500, { ok: false, code: 'unexpected', error: 'Galat' })],
    ['a success that cannot be read', async () => new Response('<html>', { status: 201 })],
  ])('after %s it keeps the id of a POST although the body changed', async (_name, lost) => {
    const send = createSender();
    const corrected = { ...save, body: { input: { name: 'Contoh Dua' } } };
    fetchMock.mockImplementationOnce(lost);
    expect(await send(save)).toMatchObject({ ok: false });
    // A refusal of the second try says nothing about the first, which may still have been stored.
    fetchMock.mockResolvedValueOnce(json(401, { ok: false, code: 'session_required', error: 'Masuk lagi.' }));
    await send(corrected);
    fetchMock.mockResolvedValueOnce(json(422, { ok: false, code: 'operation_reused', error: 'Kode operasi' }));
    const answer = await send(corrected);
    expect(answer).toMatchObject({ ok: false, code: 'operation_reused' });
    expect(!answer.ok && answer.message).toMatch(/^Isian pertama sudah tersimpan/);
    await send(corrected);
    expect(new Set([0, 1, 2, 3].map((index) => sent(index).operationId)).size).toBe(1);
    expect(sent(1).input).toEqual({ name: 'Contoh Dua' });
  });

  it('keeps the id from a lost answer through a refusal until the success, then takes a new one', async () => {
    const send = createSender();
    fetchMock.mockRejectedValueOnce(new TypeError('offline'));
    await send(save);
    fetchMock.mockResolvedValueOnce(json(429, { ok: false, code: 'too_many_requests', error: 'Tunggu sebentar.' }));
    await send(save);
    fetchMock.mockImplementation(async () => json(201, { ok: true, value: { id: '1' } }));
    expect(await send(save)).toEqual({ ok: true, value: { id: '1' } });
    await send(save);
    const ids = [0, 1, 2, 3].map((index) => sent(index).operationId);
    expect(new Set(ids.slice(0, 3)).size).toBe(1);
    expect(ids[3]).not.toBe(ids[0]);
  });

  it('gives something else a new id after a lost answer, and a changed PATCH too', async () => {
    const send = createSender();
    fetchMock.mockRejectedValue(new TypeError('offline'));
    await send(save);
    await send({ ...save, url: '/api/business/lain' });
    const change = { method: 'PATCH' as const, url: '/api/business/contoh/1', body: { expectedRevision: 1, patch: { a: 1 } } };
    await send(change);
    await send(change);
    await send({ ...change, body: { expectedRevision: 1, patch: { a: 2 } } });
    const ids = [0, 1, 2, 3, 4].map((index) => sent(index).operationId);
    expect(ids[3]).toBe(ids[2]);
    expect(new Set(ids).size).toBe(4);
  });

  it('renews the id after a clear refusal, also for the same body', async () => {
    const send = createSender();
    fetchMock.mockImplementation(async () => json(422, { ok: false, code: 'x', error: 'Tidak bisa' }));
    await send(save);
    await send(save);
    expect(sent(1).operationId).not.toBe(sent(0).operationId);
  });

  it('works without randomUUID, which a phone on plain http does not have', async () => {
    const { getRandomValues } = crypto;
    vi.stubGlobal('crypto', { getRandomValues: getRandomValues.bind(crypto) });
    fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: null }));
    await createSender()(save);
    expect(sent(0).operationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it('names the fields of a refusal without the envelope around them', async () => {
    const send = createSender();
    const issues = { 'input.name': 'Wajib diisi.', 'patch.lines.0.amount': 'Salah.', 'patch.draft.title': 'Kosong.', _: 'Belum ada yang diubah.' };
    fetchMock.mockResolvedValueOnce(json(400, { ok: false, code: 'invalid_input', error: 'Periksa lagi', issues }));
    expect(await send(save)).toMatchObject({
      issues: { name: 'Wajib diisi.', 'lines.0.amount': 'Salah.', title: 'Kosong.', _: 'Belum ada yang diubah.' },
    });
  });

  it('hands on how much is unfinished, and confirms it with a new id', async () => {
    const send = createSender();
    const close = { method: 'POST' as const, url: '/api/business/projects/1/close', body: { expectedRevision: 1 } };
    const openItems = { deliverables: 2, milestones: 1 };
    fetchMock.mockResolvedValueOnce(json(422, { ok: false, code: 'open_items', error: 'Masih ada', openItems }));
    expect(await send(close)).toMatchObject({ ok: false, code: 'open_items', openItems });
    fetchMock.mockResolvedValueOnce(json(422, { ok: false, code: 'x', error: 'Tidak bisa' }));
    expect(await send({ ...close, body: { ...close.body, confirmOpenItems: openItems } })).not.toHaveProperty('openItems');
    expect(sent(1)).toMatchObject({ confirmOpenItems: openItems });
    expect(sent(1).operationId).not.toBe(sent(0).operationId);
  });

  it('survives an answer that is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    expect(await createSender()(save)).toMatchObject({ ok: false, status: 502, code: 'unreadable' });
  });
});

describe('readBusiness', () => {
  it('sends the search text in a header, never in the address', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 1 }));
    await readBusiness('/api/business/leads', { filters: { source: 'artikel', unit: '', q: 'Kopi é' } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe('/api/business/leads?source=artikel');
    expect(new Headers(init!.headers).get('x-search')).toBe('Kopi%20%C3%A9');
  });

  it('stops waiting when the caller is gone, also in a browser without AbortSignal.any', async () => {
    vi.stubGlobal('AbortSignal', { ...AbortSignal, any: undefined, timeout: undefined });
    fetchMock.mockImplementationOnce(
      (_url, init) =>
        new Promise((_resolve, reject) => init!.signal!.addEventListener('abort', () => reject(new Error('aborted')))),
    );
    const caller = new AbortController();
    const reading = readBusiness('/api/business/leads', { signal: caller.signal });
    caller.abort();
    expect(await reading).toMatchObject({ ok: false, status: 0 });
  });

  it('leaves out empty filters', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 1 }));
    await readBusiness('/api/business/leads', { filters: { q: '  ', unit: '' } });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/business/leads');
    expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).has('x-search')).toBe(false);
  });
});
