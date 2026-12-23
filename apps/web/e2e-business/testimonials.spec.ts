import { expect, expectNoSidewaysScroll, noticeOf, open, test } from './fixtures';
import { WEB_URL } from './settings';

/** From the request to the service page and off it again. The quote is made up for the test. */
test('a quote is written by the client, shown with consent and gone when it is withdrawn', async ({ page, browser, data }) => {
  test.setTimeout(90_000);
  const SHOTS = process.env.BUSINESS_E2E_SHOTS;
  const service = async (locale = '') => (await fetch(`${WEB_URL}${locale}/services/creative`)).text();
  const body = (html: string) => html.match(/<header[\s\S]*<\/footer>/)![0];
  const before = body(await service());
  const project = await data.addProject();
  await open(page, `/portfolio?tab=testimoni&project=${project.id}`);
  const asking = page.getByRole('dialog', { name: 'Ask for testimonial' });
  await expect(asking.getByRole('checkbox', { name: 'Creative' })).toBeChecked();
  await asking.getByRole('button', { name: 'Continue' }).click();
  await page.getByRole('button', { name: 'Create link', exact: true }).click();
  const link = await page.getByRole('textbox', { name: 'Link for the client' }).inputValue();

  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const client = await context.newPage();
  await client.goto(link, { waitUntil: 'networkidle' });
  const answer = client.locator('#answer');
  await answer.getByRole('radio', { name: 'Ya, saya tulis' }).check();
  await answer.getByLabel('Kutipan Anda').fill('Pendek');
  await answer.getByLabel('Nama Anda').fill('Budi Contoh');
  await answer.getByRole('button', { name: 'Periksa jawaban saya' }).click();
  await expect(answer.getByText('Tulis paling sedikit 20 karakter.')).toBeVisible();
  await expect(answer.getByText('Kutipan hanya bisa kami terima dengan persetujuan Anda.')).toBeVisible();
  await expect(answer.getByLabel('Kutipan Anda')).toBeFocused();
  for (const width of SHOTS ? [375, 1280] : []) {
    await client.setViewportSize({ width, height: 900 });
    await client.screenshot({ path: `${SHOTS}/client-testimonial-${width}.png`, fullPage: true });
  }
  await client.setViewportSize({ width: 375, height: 800 });
  await expectNoSidewaysScroll(client);
  const consent = answer.getByText('colonyhub boleh menampilkan kutipan ini');
  expect((await consent.boundingBox())!.width).toBeGreaterThan(150);
  const quote = 'Quote contoh untuk pengujian, bukan dari klien sungguhan.';
  await answer.getByLabel('Kutipan Anda').fill(quote);
  await answer.getByLabel('Jabatan Anda').fill('Direktur Contoh');
  await answer.getByRole('checkbox').check();
  await answer.getByRole('button', { name: 'Periksa jawaban saya' }).click();
  await expect(answer.locator('#confirm-heading')).toBeFocused();
  await answer.getByRole('button', { name: 'Kirim kutipan saya' }).click();
  await expect(answer.getByRole('heading', { name: 'Kutipan Anda sudah kami terima' })).toBeVisible();
  expect(body(await service())).toBe(before);

  await open(page, '/portfolio?tab=testimoni');
  await page.getByRole('link', { name: `Budi Contoh, ${project.clientName}` }).click();
  await expect(page.getByText(quote)).toBeVisible();
  await page.getByRole('button', { name: 'Publish…' }).click();
  await page.getByLabel(/English translation/).fill('A sample quote for the tests.');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(noticeOf(page)).toContainText('Testimonial published');
  await expect.poll(() => service()).toContain('A sample quote for the tests.');
  const [english, indonesian] = [await service(), await service('/id')];
  for (const text of [quote, 'Translated from Indonesian', 'Budi Contoh', 'Direktur Contoh']) expect(english).toContain(text);
  expect(indonesian).toContain(quote);
  expect(indonesian).not.toContain('A sample quote for the tests.');
  expect(english).not.toMatch(/"@type":"(Review|AggregateRating)"/);
  expect(await (await fetch(`${WEB_URL}/`)).text()).not.toContain(quote);
  expect(await (await fetch(`${WEB_URL}/services/growth`)).text()).not.toContain(quote);
  await client.goto(`${WEB_URL}/services/creative`, { waitUntil: 'networkidle' });
  for (const width of SHOTS ? [375, 1280] : []) {
    await client.setViewportSize({ width, height: 900 });
    await client.locator('section[aria-labelledby="testimonials-h2"]').screenshot({ path: `${SHOTS}/service-quote-${width}.png` });
  }
  await context.close();

  await page.getByRole('button', { name: 'Take off the site' }).click();
  const dialog = page.getByRole('dialog', { name: 'Take off the site' });
  await dialog.getByLabel('Reason').fill('Diminta klien');
  await dialog.getByRole('button', { name: 'Take off the site' }).click();
  await expect(noticeOf(page)).toContainText('Testimonial taken off the site');
  await expect.poll(async () => body(await service())).toBe(before);
});
