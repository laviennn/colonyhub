import type { Locator, Page } from '@playwright/test';
import { UNIT_SLUGS, type ProposalDraft } from '@colonyhub/content/business';
import { anonymizeClient, cancelProposal } from '@colonyhub/db';
import { actorOf, done, type Data } from './data';
import { expect, expectNoSidewaysScroll, open, sessionOf, test, uniqueName } from './fixtures';
import { CC_URL, WEB_URL } from './settings';

const printOf = (id: string, version?: number) => `/proposals/${id}/print${version ? `?versi=${version}` : ''}`;
const sheet = (page: Page) => page.locator('.pd');
const button = (page: Page) => page.getByRole('button', { name: 'Print or save as PDF', exact: true });
const newId = () => crypto.randomUUID();

/** Six units and 60 priced rows, so every kind of table and list goes over a page break. */
function largeDraft(locale: 'en' | 'id'): Partial<ProposalDraft> {
  const rows = Array.from({ length: 60 }, (_, index) => index);
  const milestones = ['Desain disetujui', 'Website tayang'].map((title) => ({ id: newId(), title, dueOn: null }));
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
      text: `Cakupan ${row}: pekerjaan yang dijelaskan dengan satu kalimat yang cukup panjang untuk lebih dari satu baris di kertas`,
    })),
    exclusions: rows.slice(0, 8).map((row) => ({ id: newId(), text: `Tidak termasuk ${row}` })),
    lines: rows.map((row) => ({
      id: newId(),
      unit: row % 10 === 9 ? null : UNIT_SLUGS[row % 6]!,
      kind: row % 10 === 9 ? 'titipan' : 'jasa',
      billing: row < 45 ? 'sekali' : 'bulanan',
      description: `Pekerjaan ${row}${row % 7 === 0 ? ' dengan keterangan yang panjang, supaya barisnya tidak muat dalam satu baris di kertas A4' : ''}`,
      amount: (row + 1) * 100_000,
    })),
    milestones,
    installments: [
      { id: newId(), label: 'Uang muka', amount: 50_000_000, milestoneId: null, dueOn: null },
      { id: newId(), label: 'Termin 2', amount: 50_000_000, milestoneId: milestones[0]!.id, dueOn: null },
      { id: newId(), label: 'Pelunasan', amount: 3_500_000, milestoneId: null, dueOn: '2027-03-31' },
    ],
    monthly: { startsOn: null, months: null, issueDay: 31 },
    assumptions: 'Teks dan foto dikirim oleh klien.',
  };
}

async function sent(data: Data, options: Parameters<Data['addProposal']>[0] = {}) {
  const proposal = await data.addProposal(options);
  return { ...proposal, ...(await data.sendProposal(proposal)), number: (await data.proposal(proposal.id))!.proposal.number! };
}

/** Sends the proposal once more, with this change. */
async function sendAgain(data: Data, id: string, change: Partial<ProposalDraft>) {
  await data.changeProposal(id, change);
  return data.sendProposal((await data.proposal(id))!.proposal);
}

/** Every text of a page in reading order, without the parts that `except` names. */
const textsOf = (place: Locator, except: string[]) =>
  place.evaluate((root, selector) => {
    const texts: string[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const text = walker.currentNode.textContent!.replace(/\s+/g, ' ').trim();
      if (text && !walker.currentNode.parentElement!.closest(selector)) texts.push(text);
    }
    return texts;
  }, except.join(', '));

/** All that the client page has and paper has not. */
const ONLY_FOR_CLIENT = {
  brand: '.rv-top',
  skipLink: '.skip-link',
  decisionForm: '#answer',
  wayToTheForm: '.rv-status',
  contact: '#contact',
  code: 'script, style',
};
/** All that paper has and the client page has not, or has in its form. */
const ONLY_ON_PAPER = { letterhead: '.pd-head', sender: '.pd-sender', approval: '.pd-together', pageRules: 'style', columnNames: '[data-only-paper]' };
const COLUMN_NAMES = ['Jumlah', 'Pembayaran', 'Tahapan', 'Tanggal', 'Amount', 'Payment', 'Milestone', 'Date'];

/** Elements that take room in the current medium and are not part of the document. */
const shownOutside = (page: Page) =>
  page.evaluate(() =>
    [...document.body.querySelectorAll('*')]
      .filter((element) => !element.closest('.pd') && !element.querySelector('.pd') && element.getClientRects().length > 0)
      .map((element) => `${element.tagName}.${element.className}`),
  );

/** The size of every page, in points. */
const pagesOf = (pdf: Buffer) =>
  [...pdf.toString('latin1').matchAll(/\/MediaBox \[0 0 ([\d.]+) ([\d.]+)\]/g)].map(([, width, height]) =>
    [width, height].map((size) => Math.round(Number(size))),
  );

test.beforeEach(({ data }) => data.fillProfile());

test.describe('Who may print', () => {
  test('nobody without a session', async ({ browser, data }) => {
    const { id } = await sent(data);
    const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
    const page = await context.newPage();
    await page.goto(`${CC_URL}${printOf(id)}`);
    await expect(page).toHaveURL(/\/login$/);
    await context.close();
  });

  test('not without proposals:view, and with nothing of the proposal in the answer', async ({ browser, data }) => {
    const { id, title, number } = await sent(data);
    const context = await browser.newContext({ storageState: sessionOf('clientsView') });
    const page = await context.newPage();
    const response = await page.goto(`${CC_URL}${printOf(id)}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Access denied');
    for (const secret of [title, number, 'PT Contoh Satu']) expect(await response!.text()).not.toContain(secret);
    await context.close();
  });

  test('a proposal or version that does not exist is not found', async ({ page, data }) => {
    const { id } = await sent(data);
    const paths = [printOf(newId()), printOf('x'), printOf(id, 2), `${printOf(id)}?versi=0`, `${printOf(id)}?versi=1&versi=1`];
    for (const path of paths) expect((await page.goto(path))!.status(), path).toBe(404);
  });
});

for (const locale of ['id', 'en'] as const) {
  test(`has the same texts and amounts as the page of the client (${locale})`, async ({ page, data }) => {
    const { id, rawToken, number } = await sent(data, { draft: largeDraft(locale) });
    await data.answer(rawToken, 'setuju');
    await open(page, printOf(id));
    await expect(sheet(page)).toHaveAttribute('lang', locale);
    await sheet(page).locator('th').evaluateAll((cells, names) => {
      for (const cell of cells) if (names.includes(cell.textContent!)) cell.setAttribute('data-only-paper', '');
    }, COLUMN_NAMES);
    const printed = await textsOf(sheet(page), Object.values(ONLY_ON_PAPER));
    // 60 scope rows, 8 exclusions, 60 prices and the rest.
    expect(printed.length).toBeGreaterThan(180);
    const totals = locale === 'id' ? ['Total sekali bayar', 'Rp103.500.000', 'Rp79.500.000'] : ['One-time total', 'Rp103.500.000', 'Rp79.500.000'];
    for (const text of totals) expect(printed).toContain(text);
    const approval = await sheet(page).locator('.pd-together').innerText();
    expect(approval).toMatch(
      locale === 'id'
        ? /Proposal ini sudah disetujui\s+Disetujui oleh Budi Contoh, \d+ \S+ \d{4} pukul \d\d\.\d\d WIB\. Versi 1\./
        : /This proposal is approved\s+Approved by Budi Contoh, \d+ \S+ \d{4} at \d\d:\d\d \(Jakarta time, WIB\)\. Version 1\./,
    );
    await expect(page.locator('.pd b')).toHaveCount(0);
    await expect(page).toHaveTitle(`Proposal ${number} ${locale === 'id' ? 'versi' : 'version'} 1 - colonyhub`);

    await open(page, `${WEB_URL}/review/${rawToken}`);
    // Both ways and in the same order, so no part or row can be missing on either side.
    expect(await textsOf(page.locator('body'), Object.values(ONLY_FOR_CLIENT))).toEqual(printed);
  });
}

test('prints the version that was sent, and tells about a newer draft on the screen only', async ({ page, data }) => {
  const { id, title, number } = await sent(data);
  await data.changeProposal(id, { title: 'Judul draft rahasia' });
  const response = await page.goto(printOf(id), { waitUntil: 'networkidle' });
  await expect(sheet(page).getByRole('heading', { level: 1 })).toHaveText(title);
  expect(await response!.text()).not.toContain('Judul draft rahasia');
  const notice = page.getByText('There is a newer draft that has not been sent. What prints here is still version 1');
  await expect(notice).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await expect(notice).toBeHidden();
  await page.emulateMedia({ media: 'screen' });

  await sendAgain(data, id, { title: 'Judul versi dua' });
  await open(page, printOf(id));
  await expect(notice).toHaveCount(0);
  await expect(sheet(page).getByRole('heading', { level: 1 })).toHaveText('Judul versi dua');
  await expect(sheet(page)).not.toContainText('sudah diganti');
  await page.getByRole('link', { name: 'Version 1, replaced' }).click();
  await expect(page).toHaveURL(new RegExp(`${id}/print\\?versi=1$`));
  await expect(sheet(page).getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page).toHaveTitle(`Proposal ${number} versi 1 - colonyhub`);
  // On paper too, or an old print could pass for the current one.
  await page.emulateMedia({ media: 'print' });
  await expect(sheet(page).getByText('Versi ini sudah diganti dengan versi 2.').first()).toBeVisible();
});

const MARKS = {
  id: {
    dibatalkan: 'Proposal ini sudah dibatalkan.',
    ditolak: 'Proposal ini ditolak.',
    kedaluwarsa: 'Masa berlaku proposal ini sudah habis.',
  },
  en: {
    dibatalkan: 'This proposal has been cancelled.',
    ditolak: 'This proposal was declined.',
    kedaluwarsa: 'This proposal has expired.',
  },
};

for (const locale of ['id', 'en'] as const) {
  test(`marks a proposal that is no longer valid, on the screen and on paper (${locale})`, async ({ page, data }) => {
    const marks = MARKS[locale];
    // On the cover, and on the page after it in case the two get separated.
    const mark = sheet(page).locator('.pd-mark');
    const expectMark = async (id: string, text: string, notice: string) => {
      await open(page, printOf(id));
      await expect(mark).toHaveText([text, text]);
      await expect(mark.first()).toBeVisible();
      const alert = page.locator('.cc-alert').filter({ hasText: notice });
      await expect(alert).toBeVisible();
      await page.emulateMedia({ media: 'print' });
      await expect(mark.first()).toBeVisible();
      await expect(mark.last()).toBeVisible();
      await expect(alert).toBeHidden();
      await page.emulateMedia({ media: 'screen' });
    };

    // The daily job has not run: the status still says that it was sent.
    const lapsed = await sent(data, { draft: { locale } });
    await open(page, printOf(lapsed.id));
    await expect(mark).toHaveCount(0);
    await data.expireLink(lapsed.linkId);
    expect((await data.proposal(lapsed.id))!.proposal.status).toBe('terkirim');
    await expectMark(lapsed.id, marks.kedaluwarsa, 'Version 1 has expired.');

    const declined = await sent(data, { draft: { locale } });
    await data.answer(declined.rawToken, 'tolak', 'Belum tahun ini');
    await expectMark(declined.id, marks.ditolak, 'The client declined version 1.');

    const cancelled = await sent(data, { draft: { locale } });
    const { revision } = await data.changeProposal(cancelled.id, { title: 'Judul draft rahasia' });
    await done(cancelProposal(cancelled.id, revision, actorOf('superadmin'), newId()));
    await expectMark(cancelled.id, marks.dibatalkan, 'This proposal is cancelled.');
  });
}

test('a declined version keeps its mark when a new draft is started', async ({ page, data }) => {
  const { id, rawToken } = await sent(data);
  await data.answer(rawToken, 'tolak', 'Belum tahun ini');
  await data.changeProposal(id, { title: 'Judul draft rahasia' });
  await open(page, printOf(id));
  await expect(sheet(page).locator('.pd-mark')).toHaveText([MARKS.id.ditolak, MARKS.id.ditolak]);
  await expect(page.locator('.cc-alert')).toContainText(['There is a newer draft', 'The client declined version 1.']);
});

test('tells on the screen only that the client asked for a revision', async ({ page, data }) => {
  const { id, rawToken } = await sent(data);
  await data.answer(rawToken, 'revisi', 'Tolong ubah');
  await open(page, printOf(id));
  const notice = page.getByText('The client asked for changes to version 1.');
  await expect(notice).toBeVisible();
  await expect(sheet(page).locator('.pd-mark')).toHaveCount(0);
  await expect(sheet(page)).not.toContainText(/revisi/i);
  await page.emulateMedia({ media: 'print' });
  await expect(notice).toBeHidden();
});

test('the source has no bank account and nothing internal, for whoever opens it', async ({ browser, data }) => {
  const draft = data.proposalDraft();
  const { id, clientId } = await sent(data, { draft });
  const { client } = (await data.client(clientId))!;
  for (const role of ['superadmin', 'proposalsView'] as const) {
    const context = await browser.newContext({ storageState: sessionOf(role) });
    const page = await context.newPage();
    const html = await (await page.goto(`${CC_URL}${printOf(id)}`))!.text();
    const flight = await (await context.request.get(`${CC_URL}${printOf(id)}?_rsc=1`, { headers: { rsc: '1' } })).text();
    for (const source of [html, flight]) {
      expect(source).toContain('PT Contoh Satu');
      expect(source).toContain(client.name);
      for (const secret of ['Bank Contoh', '1234567890', 'bankAccounts', draft.scope[0]!.id, draft.lines[0]!.id, 'contentHash', 'tokenHash']) {
        expect(source, `${role}: ${secret}`).not.toContain(secret);
      }
    }
    await context.close();
  }
});

test('an empty profile prints without gaps or labels, and the screen says what is missing', async ({ page, browser, data }) => {
  await data.clearProfile();
  const { id } = await sent(data);
  await open(page, printOf(id));
  await expect(sheet(page).locator('.pd-head')).toHaveText('colonyhub');
  await expect(sheet(page)).not.toContainText(/NPWP|undefined|null|belum/i);
  await expect(sheet(page).locator('.pd-foot')).toHaveCount(0);
  const notice = page.getByText('Missing from the business profile, so not printed');
  await expect(notice).toContainText('legal name, address, email, phone, NPWP, Indonesian footer.');
  await expect(notice.getByRole('link', { name: 'Complete it in Settings' })).toHaveAttribute('href', '/settings#business-profile');
  await page.emulateMedia({ media: 'print' });
  await expect(notice).toBeHidden();

  const context = await browser.newContext({ storageState: sessionOf('proposalsView') });
  const other = await context.newPage();
  await open(other, `${CC_URL}${printOf(id)}`);
  await expect(other.locator('.cc-alert')).toContainText('A superadmin can complete it in Settings.');
  await expect(other.locator('a[href^="/settings"]')).toHaveCount(0);
  await context.close();
});

test('a filled profile is printed with its footer in the language of the proposal', async ({ page, data }) => {
  await data.fillProfile({ taxId: '01.234.567.8-901.000', documentFooter: { id: 'Penutup Indonesia', en: 'English closing' } });
  const { id } = await sent(data, { draft: { locale: 'en' } });
  await open(page, printOf(id));
  await expect(sheet(page).locator('.pd-sender')).toContainText('Tax ID (NPWP) 01.234.567.8-901.000');
  await expect(sheet(page).locator('.pd-foot')).toHaveText('English closing');
  await expect(page.locator('.cc-alert')).toHaveCount(0);
});

test('without a sent version there is no link to print, and the page says why', async ({ page, data }) => {
  const proposal = await data.addProposal();
  await open(page, `/proposals/${proposal.id}`);
  await expect(page.getByRole('link', { name: 'Print', exact: true })).toHaveCount(0);
  await open(page, printOf(proposal.id));
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing to print yet');
  await expect(sheet(page)).toHaveCount(0);
  await expect(button(page)).toHaveCount(0);
  expect(await page.content()).not.toContain(proposal.title);
  await page.getByRole('link', { name: 'Back to proposal' }).click();
  await expect(page).toHaveURL(new RegExp(`/proposals/${proposal.id}$`));

  await data.sendProposal(proposal);
  await open(page, `/proposals/${proposal.id}`);
  await page.getByRole('link', { name: 'Print', exact: true }).click();
  await expect(sheet(page).getByRole('heading', { level: 1 })).toHaveText(proposal.title);
  // Also when the page is not loaded anew.
  await expect(page).toHaveTitle(/^Proposal PRO-\d{4}-\d{4} versi 1 - colonyhub$/);
  await page.getByRole('link', { name: 'Back to proposal' }).click();
  await expect(page).toHaveTitle('Proposal | colonyhub');
  await page.goBack();
  await expect(page).toHaveTitle(/^Proposal PRO-/);
});

test('an anonymized client keeps the billing name on what was sent', async ({ page, data }) => {
  const billingName = uniqueName('PT Tagihan');
  const client = await data.addClient({ billingName });
  const { id, title, rawToken } = await sent(data, { clientId: client.id });
  await data.answer(rawToken, 'revisi', 'Tolong ubah');
  await data.changeProposal(id, { title: 'Judul draft rahasia' });
  await done(anonymizeClient(client.id, actorOf('superadmin'), newId()));
  await open(page, printOf(id));
  await expect(sheet(page)).toContainText(`Proposal untuk ${billingName}`);
  await expect(sheet(page).getByRole('heading', { level: 1 })).toHaveText(title);
  await expect(page.locator('.cc-alert')).not.toContainText(['newer draft']);
});

test.describe('On paper', () => {
  test('only the document is left, light, also when the admin is dark', async ({ page, data }) => {
    const { id } = await sent(data);
    await page.addInitScript(() => localStorage.setItem('colonyhub_cc_theme', 'dark'));
    await open(page, printOf(id));
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    const colours = () =>
      sheet(page).evaluate((element) => {
        const { color, backgroundColor } = getComputedStyle(element);
        return [color, backgroundColor];
      });
    const light = ['rgb(11, 18, 48)', 'rgb(255, 255, 255)'];
    expect(await colours()).toEqual(light);
    await expect(page.locator('.cc-sidebar')).toBeVisible();
    expect((await shownOutside(page)).length).toBeGreaterThan(10);

    await page.emulateMedia({ media: 'print' });
    expect(await colours()).toEqual(light);
    expect(await shownOutside(page)).toEqual([]);
    for (const place of [page.locator('.cc-sidebar'), page.locator('.cc-mobile-tabbar'), button(page)]) await expect(place).toBeHidden();
    const paper = await page.evaluate(() =>
      [document.documentElement, document.body].map((element) => {
        const { backgroundColor, colorScheme } = getComputedStyle(element);
        return [backgroundColor, colorScheme];
      }),
    );
    expect(paper).toEqual([['rgb(255, 255, 255)', 'light'], ['rgb(255, 255, 255)', 'light']]);
  });

  test('a small proposal and one with 60 rows come out on A4', async ({ page, data }) => {
    const small = await sent(data);
    const large = await sent(data, { draft: largeDraft('id') });
    const pages: number[] = [];
    for (const { id } of [small, large]) {
      await open(page, printOf(id));
      const sizes = pagesOf(await page.pdf({ preferCSSPageSize: true }));
      for (const [width, height] of sizes) {
        expect(Math.abs(width! - 595)).toBeLessThanOrEqual(1);
        expect(Math.abs(height! - 842)).toBeLessThanOrEqual(1);
      }
      pages.push(sizes.length);
    }
    // The cover, and what the proposal says.
    expect(pages[0]).toBeGreaterThanOrEqual(2);
    expect(pages[0]).toBeLessThanOrEqual(3);
    expect(pages[1]).toBeGreaterThan(4);
    await expect(sheet(page).locator('.pd-table thead').first()).toHaveCSS('display', 'table-header-group');
  });

  test('uses fonts of this site that have arrived', async ({ page, data }) => {
    const { id } = await sent(data);
    const outside: string[] = [];
    page.on('request', (request) => {
      if (/^https?:/.test(request.url()) && !request.url().startsWith(CC_URL)) outside.push(request.url());
    });
    await open(page, printOf(id));
    const loaded = await page.evaluate(async () => {
      await document.fonts.ready;
      return [...new Set([...document.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replaceAll('"', '')))];
    });
    expect(loaded).toEqual(expect.arrayContaining(['Inter', 'JetBrains Mono', 'Sora']));
    expect(outside).toEqual([]);
  });
});

test.describe('The print button', () => {
  test('opens the print window once per press, with the keyboard, after the fonts', async ({ page, data }) => {
    const { id } = await sent(data);
    await page.addInitScript(() => {
      const calls: string[] = [];
      Object.assign(window, { calls, print: () => calls.push(document.fonts.status) });
    });
    const calls = () => page.evaluate(() => (window as unknown as { calls: string[] }).calls);
    await open(page, printOf(id));
    await button(page).focus();
    await page.keyboard.press('Enter');
    await expect.poll(calls).toEqual(['loaded']);

    // A font that is still on its way, and someone who presses twice.
    await page.evaluate(() => {
      const ready = new Promise<void>((arrive) => Object.assign(window, { arrive }));
      Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } });
    });
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await page.waitForTimeout(200);
    expect(await calls()).toEqual(['loaded']);
    await page.evaluate(() => (window as unknown as { arrive: () => void }).arrive());
    await expect.poll(calls).toHaveLength(2);
  });

  test('prints nothing when the reader has left before the fonts came', async ({ page, data }) => {
    const { id } = await sent(data);
    await sendAgain(data, id, { title: 'Judul versi dua' });
    await page.addInitScript(() => Object.assign(window, { calls: 0, print: () => (window as unknown as { calls: number }).calls++ }));
    await open(page, printOf(id));
    const pressThen = async (leave: () => Promise<void>) => {
      await page.evaluate(() => {
        const ready = new Promise<void>((arrive) => Object.assign(window, { arrive }));
        Object.defineProperty(document, 'fonts', { configurable: true, value: { status: 'loading', ready } });
      });
      await button(page).click();
      await leave();
      await page.evaluate(() => (window as unknown as { arrive: () => void }).arrive());
      await page.waitForTimeout(200);
      expect(await page.evaluate(() => (window as unknown as { calls: number }).calls)).toBe(0);
    };
    // Another version is another document, on the same page.
    await pressThen(async () => {
      await page.getByRole('link', { name: 'Version 1, replaced' }).click();
      await expect(sheet(page).locator('.pd-mark').first()).toBeVisible();
    });
    await pressThen(async () => {
      await page.getByRole('link', { name: 'Back to proposal' }).click();
      await expect(sheet(page)).toHaveCount(0);
    });
  });

  test('says so when the browser cannot print', async ({ page, data }) => {
    const { id } = await sent(data);
    await page.addInitScript(() => Object.assign(window, { print: undefined }));
    await open(page, printOf(id));
    await button(page).click();
    await expect(page.getByRole('status').filter({ hasText: 'This browser cannot print' })).toBeVisible();
  });
});

test('fits every screen', async ({ page, data }) => {
  await data.clearProfile();
  const { id } = await sent(data, { draft: largeDraft('en') });
  await sendAgain(data, id, { title: 'Websitedengannamayangsangatpanjangsekalitanpaspasisamasekalidisini dan lainnya' });
  for (const width of [320, 375, 768, 1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page, printOf(id, 1));
    await expectNoSidewaysScroll(page);
    await expect(button(page)).toBeInViewport();
  }
});
