import { describe, expect, it } from 'vitest';
import { getClientIp, isSameOriginRequest, readJsonBody } from '../index';

const post = (headers: Record<string, string>, body?: string, url = 'http://localhost:3000/api/x') =>
  new Request(url, { method: 'POST', headers, body });

describe('isSameOriginRequest', () => {
  it('accepts the origin of the address and of the host it was sent to', () => {
    expect(isSameOriginRequest(post({ origin: 'http://localhost:3000' }))).toBe(true);
    const production = { host: 'colonyhub.id', 'x-forwarded-proto': 'https' };
    expect(isSameOriginRequest(post({ ...production, origin: 'https://colonyhub.id' }))).toBe(true);
    const preview = { 'x-forwarded-host': 'web-git-branch.vercel.app', 'x-forwarded-proto': 'https' };
    expect(isSameOriginRequest(post({ ...preview, origin: 'https://web-git-branch.vercel.app' }))).toBe(true);
  });

  it('refuses another origin, another protocol and a request that names none', () => {
    const production = { host: 'colonyhub.id', 'x-forwarded-proto': 'https' };
    expect(isSameOriginRequest(post({ ...production, origin: 'https://jahat.test' }))).toBe(false);
    expect(isSameOriginRequest(post({ ...production, origin: 'https://colonyhub.id.jahat.test' }))).toBe(false);
    expect(isSameOriginRequest(post({ ...production, origin: 'http://colonyhub.id' }))).toBe(false);
    expect(isSameOriginRequest(post({ ...production, origin: 'null' }))).toBe(false);
    expect(isSameOriginRequest(post(production))).toBe(false);
    expect(isSameOriginRequest(post({ ...production, 'sec-fetch-site': 'same-origin' }))).toBe(true);
  });

  it('accepts one more address only when it is given', () => {
    const request = post({ origin: 'https://admin.colonyhub.id' });
    expect(isSameOriginRequest(request)).toBe(false);
    expect(isSameOriginRequest(request, 'https://admin.colonyhub.id/login')).toBe(true);
    expect(isSameOriginRequest(request, 'bukan alamat')).toBe(false);
  });
});

it('stops reading a body that is too large, also without a length', async () => {
  expect(await readJsonBody(post({}, '{"a":1}'), 7)).toEqual({ ok: true, value: { a: 1 } });
  expect(await readJsonBody(post({}, '{"a":12}'), 7)).toMatchObject({ ok: false, status: 413 });
  expect(await readJsonBody(post({ 'content-length': '900' }, '{}'), 7)).toMatchObject({ ok: false, status: 413 });
  expect(await readJsonBody(post({}, '{"a"'), 7)).toMatchObject({ ok: false, status: 400 });
});

it('takes the address that the platform puts first', () => {
  expect(getClientIp(post({ 'x-forwarded-for': '203.0.113.7, 10.0.0.1' }))).toBe('203.0.113.7');
  expect(getClientIp(post({ 'x-real-ip': '203.0.113.8' }))).toBe('203.0.113.8');
});
