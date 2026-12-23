import type { AttentionItem } from '@colonyhub/db';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderDigest } from '../digest-email';
import { getAdminUrl, getMailer } from '../mailer';

const item = (more: Partial<AttentionItem> = {}): AttentionItem => ({
  kind: 'follow_up',
  state: 'hari_ini',
  title: 'Tindak lanjut',
  clientName: 'CV Contoh Dua',
  dueOn: '2027-01-06',
  href: '/clients',
  menu: 'clients',
  ...more,
});
const render = (items: AttentionItem[]) => renderDigest({ today: '2027-01-06', items, adminUrl: 'https://admin.contoh.test' });

describe('renderDigest', () => {
  it('has the count, the date, the list and one link', () => {
    const { subject, text, html } = render([
      item({ state: 'terlambat', dueOn: '2027-01-04', title: 'Invoice INV-2027-0001', clientName: 'PT Contoh Satu' }),
      item(),
      item({ state: 'mendatang', dueOn: '2027-01-09', title: 'Domain contoh.id habis', clientName: null }),
    ]);
    expect(subject).toBe('3 hal perlu ditangani, 6 Januari');
    expect(text).toContain('Terlambat\n- Terlambat 2 hari: Invoice INV-2027-0001 · PT Contoh Satu');
    expect(text).toContain('- Hari ini: Tindak lanjut · CV Contoh Dua');
    expect(text).toContain('- 3 hari lagi: Domain contoh.id habis');
    expect(html.match(/href=/g)).toHaveLength(1);
    expect(text.match(/https:/g)).toHaveLength(1);
  });

  it('escapes names, and leaves out amounts, numbers and addresses', () => {
    const { html, text } = render([
      item({ clientName: '<img src=x onerror="a()"> & Co' }),
      item({ title: 'Deliverable Rp 7.654.321', clientName: 'Budi 0812-3456-7890 budi@contoh.test' }),
    ]);
    expect(html).toContain('&lt;img src=x onerror=&quot;a()&quot;&gt; &amp; Co');
    expect(html).not.toContain('<img');
    expect(html + text).not.toMatch(/7[.,]?654|0812|budi@/);
  });

  it('stops after 40 lines and says how many are left', () => {
    expect(render(Array(45).fill(item())).text).toContain('Dan 5 lagi di Command Center.');
  });
});

describe('getMailer', () => {
  const mail = { to: 'satu@contoh.test', subject: 'S', text: 'T', html: 'H', idempotencyKey: 'digest-2027-01-06-1' };
  const answer = (status: number, body: object) => vi.mocked(fetch).mockResolvedValue(Response.json(body, { status }));
  beforeEach(() => {
    vi.stubGlobal('fetch', vi.fn());
    vi.stubEnv('RESEND_API_KEY', 'kunci-tes');
    vi.stubEnv('DIGEST_FROM', 'colonyhub <ringkasan@contoh.test>');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it.each(['RESEND_API_KEY', 'DIGEST_FROM'])('is off without %s', (name) => {
    vi.stubEnv(name, ' ');
    expect(getMailer()).toBeNull();
  });

  it('sends the key of the email in the header that Resend documents', async () => {
    answer(200, { id: 'surat-1' });
    expect(await getMailer()!.send(mail)).toEqual({ id: 'surat-1' });
    const [url, init] = vi.mocked(fetch).mock.calls[0]!;
    expect(url).toBe('https://api.resend.com/emails');
    expect(init!.headers).toMatchObject({ Authorization: 'Bearer kunci-tes', 'Idempotency-Key': mail.idempotencyKey });
    expect(JSON.parse(init!.body as string)).toEqual({
      from: 'colonyhub <ringkasan@contoh.test>',
      to: ['satu@contoh.test'],
      subject: 'S',
      text: 'T',
      html: 'H',
    });
  });

  it('counts an email that was accepted earlier with another list, and refuses other errors by name only', async () => {
    answer(409, { name: 'invalid_idempotent_request' });
    expect(await getMailer()!.send(mail)).toEqual({ id: 'accepted-earlier' });
    answer(409, { name: 'concurrent_idempotent_requests' });
    await expect(getMailer()!.send(mail)).rejects.toMatchObject({ name: 'MailerError409' });
    answer(422, { message: 'satu@contoh.test' });
    await expect(getMailer()!.send(mail)).rejects.not.toThrow('contoh.test');
  });

  it('links to the production admin when nothing is set there', () => {
    vi.stubEnv('COMMAND_CENTER_URL', '');
    vi.stubEnv('VERCEL_ENV', 'production');
    expect(getAdminUrl()).toBe('https://admin.colonyhub.id');
  });
});
