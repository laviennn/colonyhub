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

  it('names the fields of a refusal without the envelope around them', async () => {
    const send = createSender();
    const issues = { 'input.name': 'Wajib diisi.', 'patch.lines.0.amount': 'Salah.', _: 'Belum ada yang diubah.' };
    fetchMock.mockResolvedValueOnce(json(400, { ok: false, code: 'invalid_input', error: 'Periksa lagi', issues }));
    expect(await send(save)).toMatchObject({
      issues: { name: 'Wajib diisi.', 'lines.0.amount': 'Salah.', _: 'Belum ada yang diubah.' },
    });
  });

  it('survives an answer that is not JSON', async () => {
    fetchMock.mockResolvedValueOnce(new Response('<html>', { status: 502 }));
    expect(await createSender()(save)).toMatchObject({ ok: false, status: 502, code: 'unexpected' });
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

  it('leaves out empty filters', async () => {
    fetchMock.mockResolvedValueOnce(json(200, { ok: true, value: 1 }));
    await readBusiness('/api/business/leads', { filters: { q: '  ', unit: '' } });
    expect(fetchMock.mock.calls[0]![0]).toBe('/api/business/leads');
    expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).has('x-search')).toBe(false);
  });
});
