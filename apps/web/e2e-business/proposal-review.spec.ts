import type { Browser, BrowserContext, Locator, Page, Route } from '@playwright/test';
import { UNIT_SLUGS, type ProposalDraft } from '@colonyhub/content/business';
import { startWeb } from '../e2e/own-server';
import type { Data } from './data';
import { expect, expectNoSidewaysScroll, loseNextAnswer, open, sessionOf, test } from './fixtures';
import { SERVER_ENV, WEB_URL } from './settings';

/** The page that a client opens with a link, so nobody is signed in here. */
test.use({ role: null });

/** Every test comes from an address of its own, or together they would reach the limit per address. */
let visitor = 0;
test.beforeEach(({ context }) => context.setExtraHTTPHeaders({ 'x-forwarded-for': `198.51.100.${(visitor += 1)}` }));

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;
const TRACKERS = /googletagmanager|google-analytics|gtag|fbevents|facebook|G-UJI|GTM-UJI/i;
const CLOSED = { en: 'This link was not found or has been replaced', id: 'Tautan ini tidak ditemukan atau sudah diganti' };

const pageOf = (token: string) => `${WEB_URL}/review/${token}`;
const apiOf = (token: string) => `${WEB_URL}/api/review/${token}`;
const unknownToken = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
const button = (place: Page | Locator, name: string) => place.getByRole('button', { name, exact: true });
const answerOf = (page: Page) => page.locator('#answer');
const body = (decision: string, note: string | null = null, name = 'Budi Contoh') => ({
  name,
  decisions: [{ itemRef: 'utama', decision, note }],
});

async function sent(data: Data, options: Parameters<Data['addProposal']>[0] = {}) {
  const proposal = await data.addProposal(options);
  return { ...proposal, ...(await data.sendProposal(proposal)) };
}

const post = (token: string, payload: unknown, headers: Record<string, string> = {}) =>
  fetch(apiOf(token), {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: WEB_URL, ...headers },
    body: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });

/** Every kind of row at once: six units, 60 rows, both kinds of billing, pass-through costs. */
function largeDraft(locale: 'en' | 'id'): Partial<ProposalDraft> {
  const rows = Array.from({ length: 60 }, (_, index) => index);
  const newId = () => crypto.randomUUID();
  const milestones = ['Desain disetujui', 'Website tayang'].map((title) => ({ id: newId(), title, dueOn: null }));
  const line = { kind: 'jasa', billing: 'sekali' } as const;
  // Half of the headings belong to no unit.
  const headings = UNIT_SLUGS.map((unit, index) => ({ id: newId(), title: `Bagian ${index + 1}`, unit: index % 2 ? unit : null }));
  return {
    locale,
    model: 'scale',
    units: [...UNIT_SLUGS],
    summary: 'Baris pertama.\n\nBaris kedua <b>tebal</b>.',
    headings,
    scope: rows.map((row) => ({
      id: newId(),
      headingId: headings[row % 6]!.id,
      text: `Cakupan ${row}: pekerjaan yang dijelaskan dengan satu kalimat yang cukup panjang untuk satu baris`,
    })),
    exclusions: rows.slice(0, 8).map((row) => ({ id: newId(), text: `Tidak termasuk ${row}` })),
    lines: [
      { ...line, id: newId(), unit: 'web-development', description: 'Website perusahaan dengan delapan halaman', amount: 24_500_000 },
      { ...line, id: newId(), unit: 'creative', description: 'Konsultasi awal', amount: 0 },
      { ...line, id: newId(), unit: null, kind: 'titipan', description: 'Domain dan lisensi huruf', amount: 1_500_000 },
      { ...line, id: newId(), unit: 'social', billing: 'bulanan', description: 'Konten media sosial', amount: 7_000_000 },
      { ...line, id: newId(), unit: 'growth', kind: 'titipan', billing: 'bulanan', description: 'Anggaran iklan', amount: 5_000_000 },
    ],
    milestones,
    installments: [
      { id: newId(), label: 'Uang muka', amount: 10_000_000, milestoneId: null, dueOn: null },
      { id: newId(), label: 'Termin 2', amount: 8_000_000, milestoneId: milestones[0]!.id, dueOn: null },
      { id: newId(), label: 'Pelunasan', amount: 8_000_000, milestoneId: null, dueOn: '2027-03-31' },
    ],
    monthly: { startsOn: null, months: null, issueDay: 31 },
    assumptions: 'Teks dan foto dikirim oleh klien.',
  };
}

/** Fills in the form and goes on to the last check. */
async function fillIn(page: Page, choice: string, note = '', name = 'Budi Contoh'): Promise<void> {
  const answer = answerOf(page);
  await answer.getByRole('radio', { name: choice }).check();
  await answer.getByRole('textbox').first().fill(name);
  if (note) await answer.getByRole('textbox').nth(1).fill(note);
  await answer.locator('button[type="submit"]').click();
  await expect(answer.locator('#confirm-heading')).toBeFocused();
}

/** What the browser asked for from other places than this site. Nothing really leaves. */
async function recordOutside(context: BrowserContext): Promise<string[]> {
  const outside: string[] = [];
  const isOutside = (address: string | URL) => /^(https?|wss?):/.test(`${address}`) && new URL(address).origin !== WEB_URL;
  context.on('request', (request) => {
    if (isOutside(request.url())) outside.push(request.url());
  });
  await context.route(isOutside, (route) => route.fulfill({ status: 200, contentType: 'text/javascript', body: '' }));
  return outside;
}

test.describe('Reading', () => {
  test('a link preview changes nothing and sees nothing of the client', async ({ data }) => {
    const proposal = await sent(data);
    const clientName = (await data.client(proposal.clientId))!.client.name;
    for (const agent of ['WhatsApp/2.23', 'facebookexternalhit/1.1']) {
      for (let visit = 0; visit < 2; visit += 1) {
        const response = await fetch(pageOf(proposal.rawToken), { headers: { 'user-agent': agent }, redirect: 'manual' });
        expect(response.status).toBe(200);
        const html = await response.text();
        const shown = [...html.matchAll(/<title>[^<]*<\/title>|<meta [^>]*>/g)].join('\n');
        expect(shown).toContain('<title>Dokumen dari colonyhub</title>');
        expect(shown).toContain('noindex');
        for (const secret of [clientName, proposal.title, 'PROP', 'Rp', proposal.rawToken]) expect(shown).not.toContain(secret);
      }
      // Also when such a program runs the script of the page.
      const mark = await post(proposal.rawToken, { opened: true }, { 'user-agent': agent });
      expect(mark.status).toBe(204);
    }
    const stored = (await data.proposal(proposal.id))!;
    expect(stored.proposal.status).toBe('terkirim');
    expect(stored.links).toMatchObject([{ state: 'aktif', firstOpenedAt: null, decisions: [] }]);
  });

  test('the first visit of a person is noted, and a failure of that is not shown', async ({ page, data }) => {
    const { id, rawToken } = await sent(data);
    await page.route('**/api/review/*', (route) => route.abort());
    await open(page, pageOf(rawToken));
    await expect(answerOf(page)).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
    expect((await data.proposal(id))!.links[0]!.firstOpenedAt).toBeNull();
    await page.unroute('**/api/review/*');
    await open(page, pageOf(rawToken));
    await expect.poll(async () => (await data.proposal(id))!.links[0]!.firstOpenedAt).not.toBeNull();
    const first = (await data.proposal(id))!.links[0]!.firstOpenedAt;
    const marks: string[] = [];
    page.on('request', (request) => request.method() === 'POST' && marks.push(request.url()));
    await open(page, pageOf(rawToken));
    expect(marks).toEqual([]);
    expect((await data.proposal(id))!.links[0]!.firstOpenedAt).toEqual(first);
  });

  for (const locale of ['id', 'en'] as const) {
    test(`shows the whole proposal in the language of its link (${locale})`, async ({ page, data }) => {
      const { rawToken } = await sent(data, { draft: largeDraft(locale) });
      const response = await page.goto(pageOf(rawToken), { waitUntil: 'networkidle' });
      expect(new URL(page.url()).pathname).toBe(`/review/${rawToken}`);
      expect(await response!.text()).toContain(`<html lang="${locale}"`);
      await expect(page.locator('html')).toHaveAttribute('lang', locale);
      await expect(page).toHaveTitle(locale === 'id' ? 'Dokumen dari colonyhub' : 'A document from colonyhub');
      const main = page.locator('main');
      const texts =
        locale === 'id'
          ? ['Total sekali bayarRp26.000.000termasuk dana titipan Rp1.500.000', 'Total per bulanRp12.000.000termasuk dana titipan Rp5.000.000',
             'Saat disetujui', 'Setelah ini selesai: Desain disetujui', '31 Maret 2027', 'Berjalan sampai dihentikan', 'Tanggal 31 setiap bulan. Di bulan yang lebih pendek']
          : ['One-time totalRp26.000.000includes Rp1.500.000 in pass-through costs', 'Total per monthRp12.000.000includes Rp5.000.000 in pass-through costs',
             'On approval', 'When this is finished: Desain disetujui', '31 March 2027', 'Runs until stopped', 'Day 31 of every month. In a shorter month'];
      for (const text of [...texts, 'Cakupan 59', 'Tidak termasuk 7', 'Rp24.500.000', 'Bagian 2', 'Baris kedua <b>tebal</b>.', 'Teks dan foto dikirim']) {
        await expect(main).toContainText(text);
      }
      // The unit of a heading or price is for the team only.
      await expect(main).not.toContainText(/(Strategy|Creative|Build|Growth|Social|Data) Unit/);
      await expect(page.locator('main b')).toHaveCount(0);
      await expect(page.locator('.floating-chat, .consent-banner')).toHaveCount(0);
    });
  }

  test('the source of the page holds nothing internal', async ({ data }) => {
    const lead = await data.addLead({ need: 'Kebutuhan internal rahasia' });
    const proposal = await sent(data, { clientId: lead.clientId, leadId: lead.id, draft: largeDraft('id') });
    const { client, contacts } = (await data.client(lead.clientId))!;
    const read = async () => (await fetch(pageOf(proposal.rawToken))).text();
    const check = (html: string) => {
      expect(html).toContain(client.name);
      // No id of any record, row or person: they are all uuids.
      expect(html).not.toMatch(UUID);
      const secrets = ['Kebutuhan internal rahasia', '@contoh.test', 'snapshot', 'tokenHash', 'createdBy', 'leadId', 'clientId', 'milestoneId', 'firstOpenedAt'];
      for (const { whatsappDigits } of contacts) if (whatsappDigits) secrets.push(whatsappDigits.slice(2));
      for (const secret of secrets) expect(html).not.toContain(secret);
      expect(html).not.toMatch(TRACKERS);
      // The status as a value, not the word in a sentence.
      expect(html).not.toMatch(/["\\]terkirim/);
    };
    check(await read());
    await data.answer(proposal.rawToken, 'revisi', 'Tolong tiga termin');
    const answered = await read();
    check(answered);
    expect(answered).toContain('Tolong tiga termin');
    // The parts that a script would ask for hold no more than that either.
    check(await (await fetch(`${pageOf(proposal.rawToken)}?_rsc=1`, { headers: { rsc: '1' } })).text());
  });

  test('can be read without JavaScript, and says how to answer then', async ({ browser, data }) => {
    const { rawToken, title } = await sent(data);
    const context = await browser.newContext({ javaScriptEnabled: false });
    const page = await context.newPage();
    await page.goto(pageOf(rawToken));
    await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
    await expect(page.locator('main')).toContainText('Desain halaman utama');
    await expect(answerOf(page).locator('noscript p')).toBeVisible();
    expect(await answerOf(page).locator('noscript p').textContent()).toContain('Formulir ini membutuhkan JavaScript');
    await expect(button(page, 'Periksa jawaban saya')).toBeDisabled();
    await expect(page.locator('#contact a[href^="https://wa.me/"]')).toBeVisible();
    await context.close();
  });

  test('a link that opens nothing says the same for every reason', async ({ page, data }) => {
    const [expired, revoked, replaced] = [await sent(data), await sent(data), await sent(data)];
    await data.expireLink(expired.linkId);
    await data.revokeLink(revoked.linkId);
    await data.changeProposal(replaced.id, { summary: 'Isi yang baru' });
    const seen: string[] = [];
    const visit = async (path: string, status: number) => {
      expect((await page.goto(`${WEB_URL}/review/${path}`, { waitUntil: 'networkidle' }))!.status()).toBe(status);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(CLOSED.en);
      await expect(page.locator('[lang="id"] h2')).toHaveText(CLOSED.id);
      await expect(page.locator('#contact a[href^="mailto:"]')).toBeVisible();
      await expect(page.locator('html')).toHaveAttribute('lang', 'en');
      await expect(page).toHaveTitle('A document from colonyhub');
      seen.push(await page.locator('body').innerText());
      for (const { title } of [expired, revoked, replaced]) expect(await page.content()).not.toContain(title);
    };
    const links = [unknownToken(), 'bukan-token', expired.rawToken, revoked.rawToken, replaced.rawToken];
    for (const link of links) await visit(link, 200);
    await visit(`${expired.rawToken}/lagi`, 404);
    expect(new Set(seen).size).toBe(1);
    // Without a script too: a client with an old link is no exception, because a new token makes it unknown.
    for (const link of links) {
      const html = await (await fetch(pageOf(link))).text();
      expect(html).toContain('<html lang="en"');
      for (const text of Object.values(CLOSED)) expect(/<main[\s\S]*<\/main>/.exec(html)?.[0]).toContain(text);
    }

    const refusals = await Promise.all(
      [unknownToken(), expired.rawToken, revoked.rawToken, replaced.rawToken].map(async (token) => {
        const response = await post(token, body('setuju'));
        return `${response.status} ${await response.text()}`;
      }),
    );
    expect(new Set(refusals)).toEqual(new Set(['404 {"ok":false,"code":"closed"}']));
  });

  test('every answer has the headers of a private page and sets no cookie', async ({ data }) => {
    const { rawToken } = await sent(data);
    const answers = {
      page: await fetch(pageOf(rawToken), { redirect: 'manual' }),
      'unknown page': await fetch(pageOf(unknownToken()), { redirect: 'manual' }),
      'refused origin': await post(rawToken, body('setuju'), { origin: 'https://jahat.test' }),
      'unknown answer': await post(unknownToken(), body('setuju')),
      'open mark': await post(rawToken, { opened: true }),
    };
    expect(Object.values(answers).map(({ status }) => status)).toEqual([200, 200, 403, 404, 204]);
    for (const [name, { headers }] of Object.entries(answers)) {
      expect(Object.fromEntries(headers), name).toMatchObject({
        'referrer-policy': 'no-referrer',
        'x-robots-tag': 'noindex, nofollow, noarchive',
        'cache-control': 'private, no-store',
        'x-frame-options': 'DENY',
        'x-content-type-options': 'nosniff',
        'content-security-policy': expect.stringContaining("default-src 'self'"),
      });
      expect(headers.getSetCookie(), name).toEqual([]);
    }
    for (const path of ['/robots.txt', '/sitemap.xml', '/sitemaps/pages.xml']) {
      expect(await (await fetch(`${WEB_URL}${path}`)).text(), path).not.toContain('review');
    }
  });
});

test('with GA4, GTM and Meta Pixel on and all cookies accepted, nothing leaves the page', async ({ page, context, as, data }) => {
  const settings = as('superadmin');
  const track = (ids: object) => settings.send('PATCH', '/api/tracking', { body: { enabled: true, ...ids } });
  expect(
    (await track({ ga4MeasurementId: 'G-UJI0000000', gtmContainerId: 'GTM-UJI0000', metaPixelId: '100000000000000' })).status,
  ).toBe(200);
  try {
    const outside = await recordOutside(context);
    await open(page, WEB_URL);
    await button(page, 'Accept all').click();
    await expect.poll(() => outside.length).toBeGreaterThanOrEqual(3);
    // All three do run on the site, with the consent that the next page could find.
    for (const tracker of ['gtag/js?id=G-UJI0000000', 'gtm.js?id=GTM-UJI0000', 'fbevents.js']) {
      expect(outside.some((address) => address.includes(tracker)), tracker).toBe(true);
    }

    const { rawToken } = await sent(data);
    outside.length = 0;
    const blocked: string[] = [];
    await page.exposeFunction('noteBlocked', (address: string) => void blocked.push(address));
    await page.addInitScript(() =>
      document.addEventListener('securitypolicyviolation', ({ blockedURI }) =>
        (window as unknown as { noteBlocked: (address: string) => void }).noteBlocked(blockedURI),
      ),
    );
    const own: string[] = [];
    page.on('request', (request) => own.push(new URL(request.url()).pathname));
    for (const path of [rawToken, unknownToken(), `${rawToken}/lagi`]) await open(page, `${WEB_URL}/review/${path}`);
    await open(page, pageOf(rawToken));
    await fillIn(page, 'Setujui');
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page)).toContainText('Jawaban Anda sudah kami terima.');
    await page.waitForTimeout(1000);
    expect(outside).toEqual([]);
    expect(blocked, 'stopped by the policy, so something tried').toEqual([]);
    for (const path of own) expect(path).toMatch(/^\/(review|api\/review|_next\/static)\/|^\/(icon|favicon|apple-icon)/);
    expect(
      await page.evaluate(() => ['dataLayer', 'gtag', 'fbq', '_fbq', 'google_tag_manager'].filter((name) => name in window)),
    ).toEqual([]);
    expect(await page.content()).not.toMatch(TRACKERS);
    // The link is kept nowhere but in the address and in the source of this page.
    const kept = await page.evaluate(() => JSON.stringify([{ ...localStorage }, { ...sessionStorage }, document.cookie, document.title]));
    expect(kept).not.toContain(rawToken);
  } finally {
    await track({ ga4MeasurementId: '', gtmContainerId: '', metaPixelId: '' });
  }
});

test('an address with a language in front leads to the page, never through the site', async ({ data }) => {
  const { rawToken } = await sent(data);
  for (const locale of ['id', 'en']) {
    const response = await fetch(`${WEB_URL}/${locale}/review/${rawToken}`, { redirect: 'manual' });
    expect(response.status).toBe(308);
    expect(new URL(response.headers.get('location')!, WEB_URL).href).toBe(pageOf(rawToken));
    expect(Object.fromEntries(response.headers), locale).toMatchObject({
      'referrer-policy': 'no-referrer',
      'x-robots-tag': 'noindex, nofollow, noarchive',
      'cache-control': 'private, no-store',
      'content-security-policy': expect.stringContaining("default-src 'self'"),
    });
  }
});

test('the browser inside Telegram is a person, its preview is not', async ({ data }) => {
  const { id, rawToken } = await sent(data);
  const firstOpenedAt = async () => (await data.proposal(id))!.links[0]!.firstOpenedAt;
  await post(rawToken, { opened: true }, { 'user-agent': 'TelegramBot (like TwitterBot)' });
  expect(await firstOpenedAt()).toBeNull();
  const inApp =
    'Mozilla/5.0 (Linux; Android 14; SM-A546E) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36 Telegram-Android/11.3.3 (Samsung SM-A546E; Android 14; SDK 34; HIGH)';
  await post(rawToken, { opened: true }, { 'user-agent': inApp });
  expect(await firstOpenedAt()).not.toBeNull();
});

test.describe('Answering', () => {
  test('approving from a phone changes the proposal, the lead and the client', async ({ page, browser, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const lead = await data.addLead();
    const proposal = await sent(data, { clientId: lead.clientId, leadId: lead.id });
    await open(page, pageOf(proposal.rawToken));
    await page.getByRole('link', { name: 'Ke bagian jawaban' }).click();
    await fillIn(page, 'Setujui');
    const answer = answerOf(page);
    for (const text of ['Jawaban AndaSetujui', proposal.title, 'versi 1', 'Total sekali bayarRp10.000.000', 'pukul 24.00 WIB', 'Budi Contoh', 'Anda menyetujui seluruh isi versi proposal ini']) {
      await expect(answer).toContainText(text);
    }
    expect((await data.proposal(proposal.id))!.proposal.status).toBe('terkirim');
    await button(answer, 'Setujui proposal ini').click();
    await expect(answer.getByRole('heading', { name: 'Proposal ini sudah disetujui' })).toBeFocused();
    await expect(answer).toContainText(/Disetujui oleh Budi Contoh, \d+ \S+ \d{4} pukul \d\d\.\d\d WIB/);
    await expect(page.locator('.rv-status')).toContainText('Proposal ini sudah disetujui.');
    await expectNoSidewaysScroll(page);

    // Still there after a reload, and to read only.
    await open(page, pageOf(proposal.rawToken));
    await expect(answer).toContainText('Disetujui oleh Budi Contoh');
    await expect(page.getByRole('radio')).toHaveCount(0);

    await inCommandCenter(browser, async (admin) => {
      await open(admin, `/proposals/${proposal.id}`);
      await expect(admin.locator('.cc-client-head .cc-badge')).toHaveText('Approved');
    });
    expect((await data.lead(lead.id))!.stage).toBe('menang');
    expect((await data.client(lead.clientId))!.client.stage).toBe('klien');
    // The address that opens all this was never written down.
    expect(await data.tablesWith(proposal.rawToken)).toEqual([]);
    expect(await data.tablesWith(proposal.linkId)).toContain('review_links');
  });

  test('a note with markup is text, on the page and in the Command Center', async ({ page, browser, data }) => {
    const proposal = await sent(data);
    const note = '<script>alert(1)</script> Tolong\ntiga termin';
    await open(page, pageOf(proposal.rawToken));
    await fillIn(page, 'Minta revisi', note, '<b>Budi</b>');
    const answer = answerOf(page);
    await expect(answer).toContainText('Anda belum menyetujui proposal ini.');
    await button(answer, 'Kirim permintaan revisi').click();
    await expect(answer.locator('blockquote')).toHaveText(note);
    await open(page, pageOf(proposal.rawToken));
    await expect(answer.locator('blockquote')).toHaveText(note);
    await expect(answer).toContainText('Diminta oleh <b>Budi</b>');
    await inCommandCenter(browser, async (admin) => {
      await open(admin, `/proposals/${proposal.id}`);
      const shown = admin.getByRole('region', { name: 'Link and client answer' });
      await expect(shown).toContainText('<script>alert(1)</script> Tolong');
      await expect(shown).toContainText('Changes requested by <b>Budi</b>');
    });
  });

  test('with the keyboard only: what is missing is named, and nothing typed gets lost', async ({ page, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const { id, rawToken } = await sent(data, { draft: { locale: 'en' } });
    await open(page, pageOf(rawToken));
    const answer = answerOf(page);
    const [name, note] = [answer.getByLabel('Your name'), answer.locator('#answer-note')];

    await button(answer, 'Check my answer').focus();
    await page.keyboard.press('Enter');
    await expect(answer.getByRole('radio', { name: 'Approve' })).toBeFocused();
    await expect(answer.getByRole('radio', { name: 'Approve' })).toHaveAccessibleDescription(/Choose one of the three answers/);
    await expect(answer.getByRole('alert').first()).toHaveText('2 things are still missing or need a correction.');

    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(answer.getByRole('radio', { name: 'Decline' })).toBeChecked();
    await page.keyboard.press('Tab');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription(/Enter your name/);
    await page.keyboard.type('Siti Contoh');
    await page.keyboard.press('Enter');
    await expect(note).toBeFocused();
    await expect(note).toHaveAttribute('aria-invalid', 'true');
    await expect(note).toHaveAccessibleDescription(/Tell us your reason/);
    const ring = await note.evaluate((field) => getComputedStyle(field).outlineStyle);
    expect(ring).toBe('solid');

    await note.fill('x'.repeat(2001));
    await name.press('Enter');
    await expect(answer.locator('#note-error')).toHaveText('Your message has 2,001 characters. It can have up to 2,000.');
    await expect(note).toHaveValue('x'.repeat(2001));
    await note.fill('Not this year');
    await name.press('Enter');
    await expect(answer.locator('#confirm-heading')).toBeFocused();
    await expect(answer).toContainText('You are declining this proposal.');
    // The first step is out of reach now.
    await expect(name).toBeHidden();
    await page.keyboard.press('Tab');
    await expect(button(answer, 'Decline this proposal')).toBeFocused();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(answer.getByRole('radio', { name: 'Decline' })).toBeFocused();
    await expect(name).toHaveValue('Siti Contoh');
    await expect(note).toHaveValue('Not this year');
    await page.keyboard.press('ArrowUp');
    await name.press('Enter');
    await expect(answer).toContainText('Your answerAsk for changes');
    await page.keyboard.press('Tab');
    await page.keyboard.press('Enter');
    await expect(answer.getByRole('heading', { name: 'Changes were requested' })).toBeFocused();
    await expect(answer).toContainText(/Requested by Siti Contoh, \d+ \w+ \d{4} at \d\d:\d\d \(Jakarta time, WIB\)/);
    expect((await data.proposal(id))!.links[0]!.decisions).toMatchObject([{ decision: 'revisi', note: 'Not this year' }]);
  });

  test('a text that the server cannot store leads back to its field', async ({ page, data }) => {
    const { rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    // An invisible sign that turns the direction of a name around.
    await fillIn(page, 'Setujui', '', 'Budi \u202Econtoh');
    await button(page, 'Setujui proposal ini').click();
    const name = answerOf(page).getByLabel('Nama Anda');
    await expect(name).toBeFocused();
    await expect(name).toHaveAccessibleDescription(/Coba ketik ulang/);
    await name.fill('Budi Contoh');
    await name.press('Enter');
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page)).toContainText('Disetujui oleh Budi Contoh');
  });

  test('a double press sends one answer', async ({ page, data }) => {
    const { id, rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    let requests = 0;
    await page.route('**/api/review/*', async (route) => {
      requests += 1;
      await new Promise((resolve) => setTimeout(resolve, 400));
      await route.continue();
    });
    await fillIn(page, 'Setujui');
    await button(page, 'Setujui proposal ini').evaluate((element: HTMLButtonElement) => {
      element.click();
      element.click();
    });
    await button(page, 'Mengirim…').press('Enter');
    await expect(answerOf(page)).toContainText('Jawaban Anda sudah kami terima.');
    expect(requests).toBe(1);
    expect((await data.proposal(id))!.links[0]!.decisions).toHaveLength(1);
  });

  test('an approval whose project cannot be made is not recorded, and can be sent again', async ({ page, data }) => {
    const { id, title, rawToken } = await sent(data);
    const repair = await data.failProject(title);
    try {
      const refused = await post(rawToken, body('setuju'));
      expect([refused.status, await refused.text()]).toEqual([503, '{"ok":false,"code":"unavailable"}']);
      await open(page, pageOf(rawToken));
      await fillIn(page, 'Setujui');
      await button(page, 'Setujui proposal ini').click();
      await expect(answerOf(page).getByRole('alert').last()).toContainText('Aman diulang');
      await expect(page.locator('body')).not.toContainText('rahasia internal');
      expect(await data.proposal(id)).toMatchObject({ proposal: { status: 'terkirim' }, links: [{ decisions: [] }] });
    } finally {
      await repair();
    }
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page)).toContainText('Disetujui oleh Budi Contoh');
    expect((await data.proposal(id))!.proposal.status).toBe('disetujui');
    expect(await data.projectsNamed(title)).toMatchObject([{ stage: 'discover', status: 'berjalan', deliverables: { done: 0, total: 1 } }]);
  });

  test('after a lost answer, sending again shows what was recorded', async ({ page, data }) => {
    const { id, rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    await loseNextAnswer(page, '**/api/review/*');
    await fillIn(page, 'Setujui');
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page).getByRole('alert').last()).toContainText('Aman diulang');
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page)).toContainText('Jawaban Anda sebenarnya sudah masuk.');
    await expect(answerOf(page)).toContainText('Disetujui oleh Budi Contoh');
    expect((await data.proposal(id))!.links[0]!.decisions).toHaveLength(1);
  });

  const DOUBT = { id: 'belum bisa memastikan', en: 'cannot tell whether' };
  const DENIAL = /tidak tercatat|belum terkirim|tidak terkirim|not recorded|not sent/i;
  const alertOf = (page: Page) => answerOf(page).locator('.rv-confirm').getByRole('alert');
  for (const locale of ['id', 'en'] as const) {
    const [choice, press] = locale === 'id' ? ['Setujui', 'Setujui proposal ini'] : ['Approve', 'Approve this proposal'];
    for (const [status, code] of [[429, 'rate_limited'], [404, 'closed'], [403, 'cross_origin'], [400, 'invalid'], [503, 'unavailable'], [0, 'offline']] as const) {
      test(`after a lost answer, ${status || code} never denies it (${locale})`, async ({ page, data }) => {
        const { id, rawToken } = await sent(data, { draft: { locale } });
        await open(page, pageOf(rawToken));
        const refuse = (route: Route) =>
          status === 0 ? route.abort() : route.fulfill({ status, json: { ok: false, code, retryAfterSeconds: 120, fields: [] } });
        await page.route('**/api/review/*', refuse);
        await loseNextAnswer(page, '**/api/review/*');
        await fillIn(page, choice);
        await button(page, press).click();
        await expect(alertOf(page)).toContainText(/Aman diulang|safe to repeat/);
        await button(page, press).click();
        await expect(button(page, press).or(alertOf(page).locator('p:focus'))).toBeVisible();
        await expect(alertOf(page)).toContainText(status === 0 || status === 503 ? /memastikan|could not confirm/ : DOUBT[locale]);
        await expect(alertOf(page)).toContainText(locale === 'id' ? /hubungi/i : /contact/i);
        expect(await answerOf(page).innerText()).not.toMatch(DENIAL);
        expect((await data.proposal(id))!.links[0]!.decisions).toHaveLength(1);

        // Back at the fields the doubt is still there, and what is on record ends it.
        await button(page, locale === 'id' ? 'Ubah jawaban' : 'Change my answer').click();
        await expect(answerOf(page).locator('form')).toContainText(DOUBT[locale]);
        await page.unroute('**/api/review/*', refuse);
        await answerOf(page).locator('button[type="submit"]').click();
        await button(page, press).click();
        await expect(answerOf(page)).toContainText(locale === 'id' ? 'sudah masuk' : 'had already arrived');
        await expect(answerOf(page)).not.toContainText(DOUBT[locale]);
      });
    }
  }

  test('a field the server cannot read after a lost answer leaves the doubt in view', async ({ page, data }) => {
    const { rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    await page.route('**/api/review/*', (route) =>
      route.fulfill({ status: 400, json: { ok: false, code: 'invalid', fields: ['decisions.0.name'] } }),
    );
    await loseNextAnswer(page, '**/api/review/*');
    await fillIn(page, 'Setujui');
    await button(page, 'Setujui proposal ini').click();
    await expect(alertOf(page)).toContainText('Aman diulang');
    await button(page, 'Setujui proposal ini').click();
    await expect(answerOf(page).locator('[name="name"]')).toBeFocused();
    await expect(answerOf(page).locator('form')).toContainText(DOUBT.id);
    expect(await answerOf(page).innerText()).not.toMatch(DENIAL);
  });

  test('after a lost request for changes that a colleague already acted on, nothing is denied', async ({ page, data }) => {
    const { id, rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    await loseNextAnswer(page, '**/api/review/*');
    await fillIn(page, 'Minta revisi', 'Tolong tiga termin');
    await button(page, 'Kirim permintaan revisi').click();
    await expect(alertOf(page)).toContainText('Aman diulang');
    await data.changeProposal(id, { summary: 'Tiga termin' });
    await button(page, 'Kirim permintaan revisi').click();
    await expect(alertOf(page)).toContainText('sudah tidak bisa dijawab di sini');
    await expect(alertOf(page)).toContainText(DOUBT.id);
    await expect(alertOf(page).locator('p')).toBeFocused();
    expect(await answerOf(page).innerText()).not.toMatch(DENIAL);
    await expect(answerOf(page)).toContainText('Tolong tiga termin');
    expect((await data.proposal(id))!.links[0]!.decisions).toMatchObject([{ decision: 'revisi', note: 'Tolong tiga termin' }]);
  });

  for (const locale of ['id', 'en'] as const) {
    test(`an approval names every part of the page, and only those (${locale})`, async ({ page, data }) => {
      const choice = locale === 'id' ? 'Setujui' : 'Approve';
      const large = await sent(data, { draft: largeDraft(locale) });
      await open(page, pageOf(large.rawToken));
      await fillIn(page, choice);
      await expect(answerOf(page)).toContainText(
        locale === 'id'
          ? 'Anda menyetujui seluruh isi versi proposal ini sesuai yang tertulis di halaman ini, termasuk ringkasan, cakupan pekerjaan, hal yang tidak termasuk, harga, ketentuan pembayaran, tahapan pekerjaan, dan hal yang kami asumsikan.'
          : 'you approve everything in this version of the proposal as it is written on this page, including the summary, the work, what is not included, the prices, the payment terms, the milestones and what we are assuming.',
      );
      const small = await sent(data, { draft: { locale, summary: '', exclusions: [] } });
      await open(page, pageOf(small.rawToken));
      await fillIn(page, choice);
      await expect(answerOf(page)).toContainText(
        locale === 'id'
          ? 'termasuk cakupan pekerjaan, harga, dan ketentuan pembayaran.'
          : 'including the work, the prices and the payment terms.',
      );
    });
  }

  test('without a connection the text stays and can be sent afterwards', async ({ page, context, data }) => {
    const { rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    await fillIn(page, 'Tolak', 'Anggaran belum ada');
    await context.setOffline(true);
    await button(page, 'Tolak proposal ini').click();
    await expect(answerOf(page).getByRole('alert').last()).toContainText('Periksa koneksi internet');
    await context.setOffline(false);
    await button(page, 'Tolak proposal ini').click();
    await expect(answerOf(page).getByRole('heading', { name: 'Proposal ini ditolak' })).toBeFocused();
  });

  test('someone else answered first: their answer is shown, and the own text stays', async ({ page, data }) => {
    const { id, rawToken } = await sent(data);
    await open(page, pageOf(rawToken));
    await fillIn(page, 'Minta revisi', 'Tolong tiga termin');
    await data.answer(rawToken, 'setuju', null, 'Siti Contoh');
    await button(page, 'Kirim permintaan revisi').click();
    const answer = answerOf(page);
    await expect(answer).toContainText('yang baru saja Anda kirim tidak tercatat');
    await expect(answer).toContainText('Disetujui oleh Siti Contoh');
    await expect(answer.locator('blockquote')).toHaveText('Tolong tiga termin');
    await expect(answer).not.toContainText('Terima kasih');
    expect((await data.proposal(id))!.proposal.status).toBe('disetujui');
  });

  for (const [what, change] of [
    ['changed', (data: Data, { id }: { id: string }) => data.changeProposal(id, { summary: 'Isi yang baru' })],
    ['expired', (data: Data, { linkId }: { linkId: string }) => data.expireLink(linkId)],
  ] as const) {
    test(`the proposal ${what} while the page was open`, async ({ page, data }) => {
      const proposal = await sent(data);
      await open(page, pageOf(proposal.rawToken));
      await fillIn(page, 'Minta revisi', 'Tolong tiga termin');
      await change(data, proposal);
      await button(page, 'Kirim permintaan revisi').click();
      const answer = answerOf(page);
      const message = answer.getByRole('alert').locator('p');
      await expect(message).toContainText('sudah tidak bisa dijawab di sini');
      await expect(message).toContainText('Jawaban Anda tidak tercatat');
      // The button that had the focus is gone.
      await expect(message).toBeFocused();
      await expect(button(answer, 'Kirim permintaan revisi')).toHaveCount(0);
      await expect(answer).toContainText('Tolong tiga termin');
      await button(answer, 'Ubah jawaban').click();
      await expect(answer.locator('#answer-note')).toHaveValue('Tolong tiga termin');
      expect((await data.proposal(proposal.id))!.links[0]!.decisions).toEqual([]);
    });
  }
});

test.describe('The API', () => {
  /** An address of its own, so that the tests do not use up each other's room. */
  const from = (address: string) => ({ 'x-forwarded-for': address });

  /** The windows are fixed, so a test must not start right before the next one. */
  async function awaitRoom() {
    const left = 600 - ((Date.now() / 1000) % 600);
    if (left < 25) await new Promise((resolve) => setTimeout(resolve, (left + 1) * 1000));
  }

  test('refuses what is not an answer from this page', async ({ data }) => {
    const { id, rawToken } = await sent(data);
    const many = { name: 'Budi', decisions: Array.from({ length: 41 }, (_, index) => ({ itemRef: `b${index}`, decision: 'setuju' })) };
    const cases: [unknown, Record<string, string>, number][] = [
      [body('setuju'), { origin: 'https://jahat.test' }, 403],
      [body('setuju'), { origin: 'null' }, 403],
      ['{"name"', {}, 400],
      ['null', {}, 400],
      [{ opened: 'true' }, {}, 400],
      [{ name: 'Budi', decisions: [] }, {}, 400],
      [many, {}, 400],
      [body('revisi'), {}, 400],
      [body('setuju', null, '\u200B'), {}, 400],
      [{ ...body('setuju'), extra: 1 }, {}, 400],
      [body('revisi', 'x'.repeat(385 * 1024)), {}, 413],
    ];
    for (const [payload, headers, status] of cases) {
      const response = await post(rawToken, payload, { ...from('203.0.113.1'), ...headers });
      expect(response.status, JSON.stringify(payload).slice(0, 60)).toBe(status);
    }
    expect((await fetch(apiOf(rawToken))).status).toBe(405);
    expect((await data.proposal(id))!.proposal.status).toBe('terkirim');
  });

  test('30 answers in 10 minutes per link, whoever sends them, and the page says so', async ({ page, data }) => {
    test.setTimeout(90_000);
    await awaitRoom();
    const { id, rawToken } = await sent(data);
    // Telling that the page was opened has its own room: any number of these leaves the answers alone.
    const marks: number[] = [];
    for (let count = 0; count < 12; count += 1) marks.push((await post(rawToken, { opened: true }, from('203.0.113.2'))).status);
    expect(marks).toEqual([...Array(10).fill(204), 429, 429]);
    for (let count = 0; count < 30; count += 1) {
      expect((await post(rawToken, {}, from(`203.0.113.${100 + count}`))).status).toBe(400);
    }
    const refused = await post(rawToken, body('setuju'), from('203.0.113.3'));
    expect(refused.status).toBe(429);
    expect(Number(refused.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(refused.headers.get('referrer-policy')).toBe('no-referrer');
    expect(refused.headers.get('cache-control')).toBe('private, no-store');

    await open(page, pageOf(rawToken));
    await fillIn(page, 'Tolak', 'Anggaran belum ada');
    await button(page, 'Tolak proposal ini').click();
    await expect(answerOf(page).getByRole('alert').last()).toContainText(/Tunggu sekitar \d+ menit/);
    await expect(button(page, 'Tolak proposal ini')).toBeVisible();
    await expect(answerOf(page)).toContainText('Anggaran belum ada');
    expect((await data.proposal(id))!.proposal.status).toBe('terkirim');
    expect(await data.tablesWith(rawToken)).toEqual([]);
    expect(await data.tablesWith('203.0.113.')).toEqual([]);
  });

  test('60 answers in 10 minutes per address, whatever the link', async () => {
    test.setTimeout(90_000);
    await awaitRoom();
    for (let count = 0; count < 60; count += 1) {
      expect((await post(unknownToken(), body('setuju'), from('203.0.113.4'))).status).toBe(404);
    }
    expect((await post(unknownToken(), body('setuju'), from('203.0.113.4'))).status).toBe(429);
    expect((await post(unknownToken(), body('setuju'), from('203.0.113.5'))).status).toBe(404);
  });
});

test('with the business suite switched off there is no page and no API, and the site is the same', async ({ page, data }) => {
  const { id, rawToken, title } = await sent(data);
  const server = await startWeb('review-off', { ...SERVER_ENV, BUSINESS_SUITE_ENABLED: '' });
  try {
    expect((await page.goto(`${server.url}/review/${rawToken}`, { waitUntil: 'networkidle' }))!.status()).toBe(404);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(CLOSED.en);
    expect(await page.content()).not.toContain(title);
    for (const payload of [body('setuju'), { opened: true }]) {
      const response = await fetch(`${server.url}/api/review/${rawToken}`, {
        method: 'POST',
        headers: { origin: server.url },
        body: JSON.stringify(payload),
      });
      expect(response.status).toBe(404);
    }
    expect((await fetch(`${server.url}/api/review/${rawToken}`)).status).toBe(404);
    expect((await data.proposal(id))!).toMatchObject({ proposal: { status: 'terkirim' }, links: [{ firstOpenedAt: null }] });
    // Next puts the tags of the head in a changing order, so compare what is shown and which scripts load.
    const [off, on] = await Promise.all(
      [server.url, WEB_URL].map(async (site) => {
        const html = await (await fetch(`${site}/about`)).text();
        return { main: /<main[\s\S]*<\/main>/.exec(html)![0], scripts: [...html.matchAll(/<script src="([^"]+)"/g)].map(([, src]) => src).sort() };
      }),
    );
    expect(off).toEqual(on);
  } finally {
    server.stop();
  }
});

for (const locale of ['id', 'en'] as const) {
  test(`a large proposal fits every width, also zoomed in (${locale})`, async ({ browser, data }) => {
    const { rawToken } = await sent(data, { draft: largeDraft(locale) });
    // 640 wide is 1280 at 200%, and 320 is the narrowest that has to work.
    for (const width of [320, 375, 640, 768, 1280, 1440]) {
      const context = await browser.newContext({ viewport: { width, height: 800 } });
      const page = await context.newPage();
      await open(page, pageOf(rawToken));
      await expectNoSidewaysScroll(page);
      const [first, second] = await answerOf(page).getByRole('radio').all();
      await second!.check();
      await answerOf(page).locator('button[type="submit"]').click();
      await expect(first!).toBeVisible();
      await expectNoSidewaysScroll(page);
      await fillIn(page, locale === 'id' ? 'Setujui' : 'Approve', 'Catatan'.repeat(30));
      await expectNoSidewaysScroll(page);
      await context.close();
    }
  });
}

async function inCommandCenter(browser: Browser, look: (page: Page) => Promise<void>): Promise<void> {
  const context = await browser.newContext({ storageState: sessionOf('superadmin') });
  const page = await context.newPage();
  const dialogs: string[] = [];
  page.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  await look(page);
  expect(dialogs).toEqual([]);
  await context.close();
}
