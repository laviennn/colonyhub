import type { Page } from '@playwright/test';
import { periodOf, todayJakarta } from '@colonyhub/content/business';
import { expect, expectNoSidewaysScroll, expectPanelClosed, noticeOf, open, openPanel, sessionOf, test } from './fixtures';
import { CC_URL, WEB_URL } from './settings';

const calendarOf = (clientId: string) => `/content-calendar?klien=${clientId}`;
const cardOf = (page: Page, title: string) => page.locator('.rv-item').filter({ hasText: title });
const choose = (page: Page, title: string, choice: string) => cardOf(page, title).getByRole('radio', { name: choice }).check();

test('a month is planned, sent in one link, and answered item by item in two visits', async ({ page, data, browser }) => {
  const client = await data.addClient({ locale: 'id' });
  await open(page, calendarOf(client.id));

  // One is planned on the screen, the others were there already.
  const form = await openPanel(page, page.getByRole('button', { name: '+ Content' }), 'Add content');
  await form.getByLabel('Title').fill('Proses produksi');
  await form.getByLabel('Publish date').fill(todayJakarta());
  await form.getByLabel('Caption').fill('Dari biji sampai cangkir.');
  await form.getByRole('button', { name: 'Save content' }).click();
  await expectPanelClosed(page);
  await expect(page.locator('.cc-month').getByRole('button', { name: /Proses produksi/ })).toBeVisible();
  const promo = await data.addContent(client.id, { title: 'Promo akhir pekan' });
  const quiz = await data.addContent(client.id, { title: 'Kuis pelanggan' });
  await data.addContent(client.id, { title: 'Ide lama', status: 'ide', plannedOn: null });
  await open(page, calendarOf(client.id));
  await expect(page.getByRole('region', { name: 'Not scheduled' }).getByText('Ide lama')).toBeVisible();

  const dialog = await openPanel(page, page.getByRole('button', { name: 'Send for approval (3)' }), 'Send for approval');
  await expect(dialog.getByRole('checkbox')).toHaveCount(3);
  await dialog.getByRole('button', { name: 'Create link (3)' }).click();
  const link = await dialog.locator('input[readonly], textarea[readonly]').first().inputValue();
  expect(link).toContain(`${WEB_URL}/review/`);
  await page.keyboard.press('Escape');

  const context = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 375, height: 800 },
    extraHTTPHeaders: { 'x-forwarded-for': '198.51.102.1' },
  });
  const visit = await context.newPage();
  await open(visit, link);
  await expect(visit.getByRole('heading', { level: 1 })).toHaveText('Rencana konten');
  await expectNoSidewaysScroll(visit);

  // The studio changes an item while the client is reading.
  await data.changeContent(quiz.id, { caption: 'Aturan yang baru' });
  await choose(visit, 'Proses produksi', 'Setujui');
  await choose(visit, 'Promo akhir pekan', 'Minta revisi');
  await choose(visit, 'Kuis pelanggan', 'Setujui');
  await visit.getByLabel('Nama Anda').fill('Budi Contoh');
  await visit.getByRole('button', { name: 'Kirim jawaban' }).click();
  await expect(cardOf(visit, 'Promo akhir pekan').getByText('Tulis apa yang perlu diubah')).toBeVisible();
  await cardOf(visit, 'Promo akhir pekan').getByRole('textbox').fill('Ganti musiknya');
  await visit.getByRole('button', { name: 'Kirim jawaban' }).click();
  const notices = visit.locator('.rv-notices');
  await expect(notices).toContainText('Jawaban Anda sudah kami terima: 2.');
  await expect(notices).toContainText('Tidak tercatat, karena berubah atau ditarik setelah dikirim: Kuis pelanggan.');
  await expect(cardOf(visit, 'Proses produksi')).toContainText('Disetujui oleh Budi Contoh');
  await expect(cardOf(visit, 'Promo akhir pekan')).toContainText('Ganti musiknya');
  await open(visit, link);
  await expect(cardOf(visit, 'Promo akhir pekan')).toContainText('Revisi diminta oleh Budi Contoh');
  await expect(cardOf(visit, 'Kuis pelanggan')).toContainText('tidak bisa dijawab di sini');
  await context.close();

  expect(await data.content(promo.id)).toMatchObject({ status: 'dikerjakan', clientNote: 'Ganti musiknya' });
  await open(page, calendarOf(client.id));
  const month = page.locator('.cc-month');
  await expect(month.getByRole('button', { name: /Proses produksi/ })).toContainText('Approved');
  await expect(month.getByRole('button', { name: /Kuis pelanggan/ })).toContainText('Needs to be sent again');
  const item = await openPanel(page, month.getByRole('button', { name: /Promo akhir pekan/ }), 'Content');
  await expect(item).toContainText('Ganti musiknya');
});

test('what the client typed stays when the answer cannot be stored, and the rest can follow later', async ({ page, data, browser }) => {
  const client = await data.addClient({ locale: 'en' });
  const items = [await data.addContent(client.id, { title: 'First post' }), await data.addContent(client.id, { title: 'Second post' })];
  const { rawToken, linkId } = await data.sendContent(client.id, items.map(({ id }) => id));
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-forwarded-for': '198.51.102.2' } });
  const visit = await context.newPage();
  await open(visit, `${WEB_URL}/review/${rawToken}`);
  await choose(visit, 'First post', 'Ask for changes');
  await cardOf(visit, 'First post').getByRole('textbox').fill('Use the other photo');
  await visit.getByLabel(/name/i).fill('Budi Contoh');

  await visit.route('**/api/review/*', (route) => route.abort());
  await visit.getByRole('button', { name: 'Send my answers' }).click();
  await expect(visit.getByRole('alert').filter({ hasText: /\S/ })).toBeVisible();
  await expect(cardOf(visit, 'First post').getByRole('textbox')).toHaveValue('Use the other photo');
  await visit.unroute('**/api/review/*');
  await visit.getByRole('button', { name: 'Send my answers' }).click();
  await expect(cardOf(visit, 'First post')).toContainText('Changes requested by Budi Contoh');

  await visit.getByRole('button', { name: 'Approve everything without an answer' }).click();
  await data.revokeLink(linkId);
  await visit.getByRole('button', { name: 'Send my answers' }).click();
  await expect(visit.getByRole('alert').filter({ hasText: 'can no longer be answered here' })).toBeVisible();
  expect(await data.content(items[1]!.id)).toMatchObject({ status: 'menunggu_klien', needsResend: true });
  await context.close();

  // The studio is told as well, before and after it changes waiting content.
  await open(page, calendarOf(client.id));
  const panel = await openPanel(page, page.locator('.cc-month').getByRole('button', { name: /Second post/ }), 'Content');
  await expect(panel).toContainText('The client cannot answer this content');
  await panel.getByRole('button', { name: 'Edit', exact: true }).click();
  await expect(panel).toContainText('must be sent to the client again');
  await panel.getByLabel('Title').fill('Second post, new');
  await panel.getByRole('button', { name: 'Save content' }).click();
  await expect(noticeOf(page)).toContainText('send it to the client again');
});

test('going on without the client asks first, and a published item needs its link', async ({ page, data }) => {
  const client = await data.addClient();
  const item = await data.addContent(client.id, { title: 'Tanpa persetujuan' });
  await open(page, calendarOf(client.id));
  const opener = page.locator('.cc-month').getByRole('button', { name: /Tanpa persetujuan/ });
  let panel = await openPanel(page, opener, 'Content');
  await panel.getByRole('button', { name: 'Mark as scheduled' }).click();
  await expect(panel).toContainText('The client has not approved this content yet.');
  await panel.getByRole('button', { name: 'Continue without approval' }).click();
  await expectPanelClosed(page);
  panel = await openPanel(page, opener, 'Content');
  await panel.getByRole('button', { name: 'Mark as published' }).click();
  await panel.getByLabel('Link to the published content').fill('https://example.com/p/1');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expectPanelClosed(page);
  expect(await data.content(item.id)).toMatchObject({ status: 'tayang', publishedUrl: 'https://example.com/p/1' });
});

test('every role gets its own part of the calendar', async ({ data, as, browser }) => {
  const client = await data.addClient();
  const item = await data.addContent(client.id);
  const input = { clientId: client.id, channel: 'instagram', format: 'feed', title: 'New' };
  const list = '/api/business/content-items';
  const request = { operationId: crypto.randomUUID(), input: { clientId: client.id, itemIds: [item.id] } };
  const send = (role: Parameters<typeof as>[0]) =>
    as(role).send('POST', `${list}/request-review`, { body: { ...request, operationId: crypto.randomUUID() } });
  const cancel = (role: Parameters<typeof as>[0]) =>
    as(role).send('POST', `${list}/${item.id}/cancel`, { body: { operationId: crypto.randomUUID(), expectedRevision: 99 } });

  expect((await as(null).get(list)).status).toBe(401);
  expect((await as('noGrant').get(list)).status).toBe(403);
  expect((await as('contentView').get(list)).status).toBe(200);
  expect((await as('contentView').create(list, input)).status).toBe(403);
  expect((await as('contentEdit').create(list, input)).status).toBe(201);
  expect((await send('contentEdit')).status).toBe(403);
  expect((await cancel('contentEdit')).status).toBe(403);
  expect((await cancel('superadmin')).status).toBe(409);
  expect((await as('contentSend').create(list, input)).status).toBe(403);
  expect((await send('contentSend')).status).toBeLessThan(300);

  const context = await browser.newContext({ storageState: sessionOf('contentView') });
  const page = await context.newPage();
  await open(page, `${CC_URL}${calendarOf(client.id)}`);
  await expect(page.getByRole('button', { name: /\+ Content|for approval/ })).toHaveCount(0);
  const panel = await openPanel(page, page.locator('.cc-month').getByRole('button', { name: new RegExp(item.title) }), 'Content');
  await expect(panel.getByRole('button', { name: /Edit|Mark|Cancel/ })).toHaveCount(0);
  await context.close();
});

test.describe('On a phone', () => {
  test.use({ viewport: { width: 375, height: 800 } });
  test('the list per day is what opens first', async ({ page, data }) => {
    const client = await data.addClient();
    await data.addContent(client.id, { title: 'Promo akhir pekan' });
    await open(page, `${calendarOf(client.id)}&bulan=${periodOf(todayJakarta())}`);
    await expect(page.locator('.cc-month')).toBeHidden();
    await expect(page.getByRole('button', { name: 'Promo akhir pekan' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'List', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expectNoSidewaysScroll(page);
    await page.getByRole('button', { name: 'Month', exact: true }).click();
    await expect(page.locator('.cc-month')).toBeVisible();
    await expectNoSidewaysScroll(page);
  });
});
