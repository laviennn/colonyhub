import { afterEach, describe, expect, it, vi } from 'vitest';
import { refreshAfter, refreshPage } from '../refresh';
import { refusal } from '../requests';

describe('refreshAfter', () => {
  it('loads the page again after a success', () => {
    expect(refreshAfter({ ok: true, value: null })).toBe('now');
  });

  it.each([404, 409, 422])('does so after %i, because what the page shows is out of date', (status) => {
    expect(refreshAfter(refusal('x', 'Tidak bisa', { status }))).toBe('now');
  });

  it.each([400, 401, 403, 413, 429])('leaves the page and what was typed in it alone after %i', (status) => {
    expect(refreshAfter(refusal('x', 'Tidak bisa', { status }))).toBe('never');
  });

  it.each([
    ['no answer', refusal('offline', 'Tidak ada koneksi')],
    ['a server error', refusal('unexpected', 'Galat', { status: 500 })],
    ['an answer that makes no sense', refusal('unreadable', 'Galat', { status: 200 })],
  ])('waits after %s, because the change may be stored', (_, answer) => {
    expect(refreshAfter(answer)).toBe('later');
  });
});

describe('refreshPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('waits for a connection, once', () => {
    const page = new EventTarget();
    const router = { refresh: vi.fn() };
    vi.stubGlobal('window', page);
    vi.stubGlobal('navigator', { onLine: false });
    refreshPage(router);
    expect(router.refresh).not.toHaveBeenCalled();
    page.dispatchEvent(new Event('online'));
    page.dispatchEvent(new Event('online'));
    expect(router.refresh).toHaveBeenCalledTimes(1);

    vi.stubGlobal('navigator', { onLine: true });
    refreshPage(router);
    expect(router.refresh).toHaveBeenCalledTimes(2);
  });
});
