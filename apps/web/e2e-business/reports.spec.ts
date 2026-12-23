import { expect, expectNoSidewaysScroll, noticeOf, open, test } from './fixtures';

/** A monthly report from the form to the page of the client. Names and numbers are made up. */
test('a report is written, shared and read, and a change closes the link', async ({ page, browser, data }) => {
  test.setTimeout(90_000);
  const SHOTS = process.env.BUSINESS_E2E_SHOTS;
  const project = await data.addProject();
  await open(page, `/reports?project=${project.id}`);
  await page.getByRole('dialog').getByRole('button', { name: /Buat/ }).click();
  await page.waitForURL(/\/reports\/[0-9a-f-]{36}$/);
  const share = page.getByRole('button', { name: /Bagikan ke klien/ });
  await share.click();
  await page.getByRole('button', { name: 'Bagikan dan buat tautan' }).click();
  await expect(page.locator('.cc-alert--error').first()).toContainText('Lengkapi');

  await page.locator('textarea').nth(0).fill('Situs contoh sudah tayang.');
  await page.locator('textarea').nth(1).fill('Teksnya selesai lebih awal.');
  const steps = page.getByRole('region', { name: 'Langkah berikutnya' });
  if ((await steps.locator('input, textarea').count()) === 0) await steps.getByRole('button', { name: /Tambah/ }).click();
  await steps.locator('input, textarea').first().fill('Menulis dua artikel contoh.');
  await page.getByRole('button', { name: 'Simpan laporan' }).click();
  await expect(page.locator('.cc-save-note')).toHaveText('Semua perubahan tersimpan');
  await share.click();
  await page.getByRole('button', { name: 'Bagikan dan buat tautan' }).click();
  const link = await page.getByRole('textbox', { name: 'Tautan untuk klien' }).inputValue();

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const client = await context.newPage();
  await client.goto(link, { waitUntil: 'networkidle' });
  await expect(client.getByText('Situs contoh sudah tayang.')).toBeVisible();
  await expect(client.locator('form')).toHaveCount(0);
  for (const width of [375, 1280]) {
    await client.setViewportSize({ width, height: 900 });
    await expectNoSidewaysScroll(client);
    if (SHOTS) await client.screenshot({ path: `${SHOTS}/client-report-${width}.png`, fullPage: true });
  }

  await open(page, page.url());
  await page.locator('textarea').nth(0).fill('Situs contoh tayang dua hari lebih awal.');
  await page.getByRole('button', { name: 'Simpan laporan' }).click();
  await page.getByRole('button', { name: 'Simpan dan tutup tautan' }).click();
  await expect(noticeOf(page)).toBeVisible();
  await client.reload();
  await expect(client.getByText('Situs contoh sudah tayang.')).toHaveCount(0);
  await context.close();
});

test('people without the menu cannot read reports', async ({ as }) => {
  expect((await as('noGrant').get('/api/business/reports')).status).toBe(403);
  expect((await as('reportsView').get('/api/business/reports')).status).toBe(200);
  expect((await as('reportsView').create('/api/business/reports', {})).status).toBe(403);
  expect((await as('reportsEdit').create('/api/business/reports', {})).status).toBe(400);
});
