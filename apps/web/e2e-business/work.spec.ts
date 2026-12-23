import type { Page } from '@playwright/test';
import { expect, expectNoSidewaysScroll, noticeOf, open, openPanel, sessionOf, test } from './fixtures';
import { CC_URL, WEB_URL } from './settings';

/**
 * A piece of work from the first draft to the site and back again. Client, texts and image are made up for
 * the test.
 */
test.describe.configure({ mode: 'serial', timeout: 150_000 });

const CHECKED = ['/', '/about', '/services', '/services/creative', '/id', '/id/services/creative'];
const SHOTS = process.env.BUSINESS_E2E_SHOTS;
const statusOf = async (path: string) => (await fetch(`${WEB_URL}${path}`, { redirect: 'manual' })).status;
const textOf = async (path: string) => (await fetch(`${WEB_URL}${path}`)).text();
/** What a page has of the menu, the footer and the content, without what the build adds around it. */
const bodyOf = async (path: string) => (await textOf(path)).match(/<header[\s\S]*<\/footer>/)![0];
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const shoot = async (page: Page, name: string) => {
  if (!SHOTS) return;
  for (const width of [375, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.screenshot({ path: `${SHOTS}/${name}-${width}.png`, fullPage: true });
  }
};

/** A photo of 1600 by 900, drawn by the browser. */
async function image(page: Page, color: string): Promise<Buffer> {
  const base64 = await page.evaluate((fill) => {
    const canvas = Object.assign(document.createElement('canvas'), { width: 1600, height: 900 });
    const context = canvas.getContext('2d')!;
    context.fillStyle = fill;
    context.fillRect(0, 0, 1600, 900);
    return canvas.toDataURL('image/png').split(',')[1]!;
  }, color);
  return Buffer.from(base64, 'base64');
}

const before = new Map<string, string>();

test('without work the site has no Work page, menu or site map', async () => {
  for (const path of CHECKED) {
    const body = await bodyOf(path);
    expect(body).not.toMatch(/href="(\/id)?\/work/);
    before.set(path, body);
  }
  for (const path of ['/work', '/id/work', '/work/apa-saja', '/sitemaps/work.xml']) expect(await statusOf(path), path).toBe(404);
  expect(await textOf('/sitemap.xml')).not.toContain('work.xml');
  expect(await textOf('/llms.txt')).not.toContain('## Work');
});

test('goes to the site with the permission of the client, and disappears without it', async ({ page, browser, data, api }) => {
  const project = await data.addProject();
  await open(page, `/portfolio?project=${project.id}`);
  const adding = page.getByRole('dialog', { name: 'Tambah karya' });
  await adding.getByRole('button', { name: 'Buat draft' }).click();
  await page.waitForURL(/\/portfolio\/[0-9a-f-]{36}$/);
  const id = page.url().split('/').at(-1)!;

  // Not complete: the client is not asked yet, and the empty fields say so.
  await button(page, 'Minta izin klien…').click();
  await button(page, 'Buat tautan').click();
  await expect(page.locator('.cc-alert--error')).toContainText('bahasa Inggris dan Indonesia');
  await expect(page.locator('[data-field="body.en.summary"], [name="body.en.summary"]').first()).toBeVisible();

  const uploads = page.locator('input[type="file"]');
  await uploads.first().setInputFiles({ name: 'utama.png', mimeType: 'image/png', buffer: await image(page, 'rgb(63, 75, 184)') });
  await expect(page.getByRole('group', { name: 'Gambar utama' }).locator('img')).toBeVisible();
  await uploads.last().setInputFiles({ name: 'galeri.png', mimeType: 'image/png', buffer: await image(page, 'rgb(138, 148, 242)') });
  await expect(page.getByRole('group', { name: 'Gambar 1' }).locator('img')).toBeVisible();
  for (const group of ['Gambar utama', 'Gambar 1']) {
    await page.getByRole('group', { name: group }).getByLabel('Teks alternatif, Inggris').fill('Sample home page');
    await page.getByRole('group', { name: group }).getByLabel('Teks alternatif, Indonesia').fill('Contoh halaman utama');
  }
  const fill = async (label: string, english: string, indonesian: string) => {
    await page.getByLabel(`${label}, Inggris`, { exact: true }).fill(english);
    await page.getByLabel(`${label}, Indonesia`, { exact: true }).fill(indonesian);
  };
  await fill('Judul', 'Sample website for testing', 'Contoh website untuk pengujian');
  await fill('Ringkasan', 'A made-up project, only for the tests.', 'Proyek karangan, hanya untuk pengujian.');
  await fill('Konteks', 'The sample client had no site.', 'Klien contoh belum punya situs.');
  await fill('Pendekatan', 'We started with one page.', 'Kami mulai dari satu halaman.');
  await fill('Yang dikerjakan', 'Design of the pages.\n\nTexts in two languages.', 'Desain halaman.\n\nTeks dua bahasa.');
  for (const [language, result] of [['Inggris', 'Ten sample pages'], ['Indonesia', 'Sepuluh halaman contoh']] as const) {
    const outcomes = page.getByRole('region', { name: `Hasil, ${language}` });
    await outcomes.getByRole('button', { name: 'Tambah hasil' }).click();
    await outcomes.getByLabel('Hasil', { exact: true }).fill(result);
    await outcomes.getByLabel('Sumber', { exact: true }).fill('Data uji');
  }
  await button(page, 'Simpan draft').click();
  await expect(noticeOf(page)).toContainText('Draft tersimpan');
  await shoot(page, 'admin-editor');
  await expectNoSidewaysScroll(page);
  await page.setViewportSize({ width: 1280, height: 720 });

  await button(page, 'Minta izin klien…').click();
  await button(page, 'Buat tautan').click();
  const link = await page.getByRole('textbox', { name: 'Tautan untuk klien' }).inputValue();
  expect(await statusOf('/work')).toBe(404);

  // The client reads both languages, and decides about the name.
  const visitor = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const client = await visitor.newPage();
  const refusedByPolicy: string[] = [];
  client.on('console', (message) => /Content Security Policy/.test(message.text()) && refusedByPolicy.push(message.text()));
  await client.goto(link, { waitUntil: 'networkidle' });
  await expect(client.getByRole('heading', { level: 1, name: 'Contoh website untuk pengujian' })).toBeVisible();
  await expect(client.getByRole('heading', { name: 'Sample website for testing' })).toBeVisible();
  await expect
    .poll(() => client.locator('.rv-image').first().evaluate((element: HTMLImageElement) => element.naturalWidth))
    .toBeGreaterThan(0);
  // Reading order on a wide screen: own language, gallery, the other language, the answer.
  const tops = await client
    .locator('#challenge-id, #gallery, #other-language, #challenge-en, #answer-heading')
    .evaluateAll((headings) => headings.map((heading) => heading.getBoundingClientRect().top));
  expect(tops).toHaveLength(5);
  expect(tops).toEqual([...tops].sort((a, b) => a - b));
  const answer = client.locator('#answer');
  await expect(answer.getByText('Bolehkah nama perusahaan')).not.toBeVisible();
  await answer.getByRole('radio', { name: 'Izinkan' }).check();
  await expect(answer.getByText('Bolehkah nama perusahaan')).toBeVisible();
  await answer.getByLabel('Nama Anda').fill('Budi Contoh');
  await answer.getByRole('button', { name: 'Periksa jawaban saya' }).click();
  await expect(answer.getByText('Pilih apakah namanya boleh ditampilkan.')).toBeVisible();
  await shoot(client, 'client-portfolio');
  await expectNoSidewaysScroll(client);
  await answer.getByRole('radio', { name: 'Jangan, samarkan namanya' }).check();
  await answer.getByRole('button', { name: 'Periksa jawaban saya' }).click();
  await answer.getByRole('button', { name: 'Izinkan halaman ini' }).click();
  await expect(answer.getByRole('heading', { name: 'Anda sudah memberi izin' })).toBeVisible();
  expect(refusedByPolicy).toEqual([]);

  await open(page, `/portfolio/${id}`);
  await expect(page.getByText('Disamarkan', { exact: true })).toBeVisible();
  await button(page, 'Terbitkan…').click();
  await button(page, 'Terbitkan').click();
  await expect(noticeOf(page)).toContainText('Karya terbit');

  const { draft } = (await api.get(`/api/business/portfolio/${id}`)).body.value;
  const path = `/work/${draft.slug}`;
  for (const checked of CHECKED) await expect.poll(() => bodyOf(checked), { message: checked }).toMatch(/href="(\/id)?\/work"/);
  for (const [address, title] of [['/work', 'Sample website for testing'], ['/id/work', 'Contoh website untuk pengujian']] as const) {
    const html = await textOf(address);
    expect(html).toContain(title);
    expect(html).not.toContain(project.clientName);
  }
  await client.goto(`${WEB_URL}${path}`, { waitUntil: 'networkidle' });
  await expect(client.locator('.primary-nav a').first()).toHaveText('Work');
  await expect(client.getByRole('heading', { level: 1 })).toHaveText('Sample website for testing');
  await expect(client.getByText('Source: Data uji')).toBeVisible();
  await expect(client.locator('main')).not.toContainText(project.clientName);
  const canonical = `https://colonyhub.id${path}`;
  await expect(client.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
  await expect(client.locator('link[hreflang="id"]')).toHaveAttribute('href', `https://colonyhub.id/id${path}`);
  const schemas = await client.locator('script[type="application/ld+json"]').allTextContents();
  expect(schemas.map((schema) => JSON.parse(schema)['@type']).sort()).toEqual(['BreadcrumbList', 'CreativeWork']);
  await client.getByRole('button', { name: 'Reject non-essential' }).click();
  await shoot(client, 'work-detail');
  await expectNoSidewaysScroll(client);
  await client.goto(`${WEB_URL}/work`, { waitUntil: 'networkidle' });
  await shoot(client, 'work-list');
  await expectNoSidewaysScroll(client);
  await client.setViewportSize({ width: 375, height: 800 });
  await client.getByRole('button', { name: 'Menu' }).click();
  await expect(client.locator('.m-link').first()).toHaveText('Work');
  await client.setViewportSize({ width: 1110, height: 800 });
  await expectNoSidewaysScroll(client);
  expect(await textOf('/sitemaps/work.xml')).toContain(`<loc>https://colonyhub.id/id${path}</loc>`);
  expect(await textOf('/sitemap.xml')).toContain('/sitemaps/work.xml');
  expect(await textOf('/llms.txt')).toContain(canonical);
  const src = draft.heroImage.src as string;
  expect((await fetch(src)).status).toBe(200);

  await button(page, 'Tarik dari situs').click();
  const dialog = page.getByRole('dialog', { name: 'Tarik dari situs' });
  await dialog.getByLabel('Alasan').fill('Diminta klien');
  await dialog.getByRole('button', { name: 'Tarik dari situs' }).click();
  await expect(noticeOf(page)).toContainText('Karya ditarik');
  for (const address of ['/work', '/id/work', path, `/id${path}`, '/sitemaps/work.xml']) {
    await expect.poll(() => statusOf(address), { message: address }).toBe(404);
  }
  expect((await fetch(src)).status).toBe(404);
  for (const checked of CHECKED) expect(await bodyOf(checked), checked).toBe(before.get(checked));
  await visitor.close();
});

test('names what leaves the site before a client is anonymized', async ({ page, data }) => {
  const project = await data.addProject();
  await data.addPublishedWork(project, 'Karya contoh untuk dihapus');
  await data.cancelProject(project);
  await open(page, `/clients/${project.clientId}`);
  const dialog = await openPanel(page, button(page, 'Hapus data pribadi'), 'Hapus data pribadi');
  await expect(dialog.getByText('Karya “Karya contoh untuk dihapus” dengan gambarnya (sedang terbit)')).toBeVisible();
  expect(await data.hasPublishedWork()).toBe(true);
  await dialog.getByRole('textbox').fill('hapus');
  await dialog.getByRole('button', { name: 'Hapus data pribadi' }).click();
  await expect(noticeOf(page)).toContainText('sudah dihapus');
  expect(await data.hasPublishedWork()).toBe(false);
  await expect.poll(() => statusOf('/work')).toBe(404);
  expect(await data.tablesWith('Karya contoh untuk dihapus')).toEqual([]);
});

test('shows each person only what they may do', async ({ browser, data }) => {
  const project = await data.addProject();
  const { id } = await data.addWork(project, 'Karya contoh peran');
  const cases = [
    ['portfolioView', []],
    ['portfolioEdit', ['Simpan draft']],
    ['portfolioPublish', ['Minta izin klien…']],
  ] as const;
  for (const [role, expected] of cases) {
    const context = await browser.newContext({ storageState: sessionOf(role) });
    const page = await context.newPage();
    await open(page, `${CC_URL}/portfolio/${id}`);
    for (const name of ['Simpan draft', 'Minta izin klien…']) {
      await expect(button(page, name), `${role}: ${name}`).toHaveCount((expected as readonly string[]).includes(name) ? 1 : 0);
    }
    await context.close();
  }
});
