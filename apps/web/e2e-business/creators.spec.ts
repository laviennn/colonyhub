import type { Page } from '@playwright/test';
import { todayJakarta } from '@colonyhub/content/business';
import { SESSION_COOKIE } from './api';
import { expect, expectNoSidewaysScroll, expectPanelClosed, noticeOf, open, openPanel, test, uniqueName } from './fixtures';
import { accountOf, type Role } from './roles';
import { CC_URL } from './settings';

const campaignPage = (id: string) => `/kol/kampanye/${id}`;

test('a creator is found, booked and paid, and Finance follows', async ({ page, data }) => {
  const client = await data.addClient();
  const name = uniqueName('Kreator');
  const handle = name.toLowerCase().replaceAll(' ', '.');
  await open(page, '/kol');
  const form = await openPanel(page, page.getByRole('button', { name: '+ Tambah kreator' }), 'Tambah kreator');
  await form.getByLabel('Nama', { exact: true }).fill(name);
  await form.getByRole('button', { name: '+ Tambah akun' }).click();
  await form.getByLabel('Nama akun atau tautan').fill(`https://www.instagram.com/${handle}/`);
  await form.getByLabel('Pengikut').fill('12.400');
  await form.getByLabel('Dicatat tanggal').fill('2026-12-01');
  await form.getByRole('button', { name: '+ Tambah tarif' }).click();
  await form.getByLabel('Untuk apa').fill('1 Reels');
  await form.getByLabel('Tarif (Rp)').fill('2.000.000');
  await form.getByRole('button', { name: 'Simpan kreator' }).click();
  await page.waitForURL(/\/kol\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('main')).toContainText(`Instagram @${handle}`);
  await expect(page.getByRole('main')).toContainText('12.400 · dicatat 1 Desember 2026');
  await expect(page.getByRole('main')).toContainText('Rp2.000.000, berlaku sejak');

  // The same account for someone else gives a warning, no refusal.
  await open(page, '/kol');
  const second = await openPanel(page, page.getByRole('button', { name: '+ Tambah kreator' }), 'Tambah kreator');
  await second.getByRole('button', { name: '+ Tambah akun' }).click();
  await second.getByLabel('Nama akun atau tautan').fill(`@${handle}`);
  await expect(second.getByText(`milik ${name}`)).toBeVisible();

  await open(page, '/kol?bagian=kampanye');
  const plan = await openPanel(page, page.getByRole('button', { name: '+ Tambah kampanye' }), 'Tambah kampanye');
  await plan.getByRole('searchbox', { name: 'Klien' }).fill(client.name);
  await plan.getByRole('button', { name: client.name }).click();
  await plan.getByLabel('Nama kampanye').fill('Peluncuran menu');
  await plan.getByRole('radio', { name: 'Uang colonyhub' }).check();
  await plan.getByLabel('Budget honor (Rp)').fill('1.500.000');
  await plan.getByRole('button', { name: 'Simpan kampanye' }).click();
  await page.waitForURL(/\/kol\/kampanye\//);
  const campaignId = page.url().split('/').at(-1)!;

  const work = await openPanel(page, page.getByRole('button', { name: '+ Tambah kerja sama' }), 'Tambah kerja sama');
  await expect(work.getByLabel('Kreator').getByRole('option', { name })).toHaveCount(1);
  await work.getByLabel('Kreator').selectOption({ label: name });
  await work.getByLabel('Yang dikerjakan').fill('1 Reels');
  await work.getByLabel('Status').selectOption('tayang');
  await work.getByRole('button', { name: 'Simpan kerja sama' }).click();
  await expect(work.getByText('Isi honornya dulu.').first()).toBeVisible();
  await work.getByLabel(/Honor/).fill('2.000.000');
  await work.getByRole('button', { name: 'Simpan kerja sama' }).click();
  await expectPanelClosed(page);
  await expect(page.getByText('Rp500.000 di atas budget')).toBeVisible();

  const before = await data.financeNow();
  const pay = await openPanel(page, page.getByRole('button', { name: `Bayar honor ${name}` }), 'Bayar honor');
  await pay.locator('input[type="file"]').setInputFiles({ name: 'bukti.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
  await expect(pay.getByText('bukti.pdf').first()).toBeVisible();
  await pay.getByRole('button', { name: 'Catat pembayaran' }).click();
  await expectPanelClosed(page);
  await expect(noticeOf(page)).toContainText('tercatat di Finance');
  await expect(page.getByRole('button', { name: /^Bayar honor/ })).toHaveCount(0);
  const paid = await data.financeNow();
  expect(paid).toEqual({ ...before, expense: before.expense + 2_000_000, net: before.net - 2_000_000 });

  // Results need a source.
  const result = await openPanel(page, page.getByRole('button', { name: `Ubah atau isi hasil ${name}` }), 'Ubah kerja sama');
  await result.getByRole('button', { name: '+ Tambah hasil' }).click();
  await result.getByLabel('Metrik').fill('Jangkauan');
  await result.getByLabel('Nilai').fill('12.400');
  await result.getByRole('button', { name: 'Simpan kerja sama' }).click();
  await expect(result.getByLabel('Sumber')).toBeFocused();
  await result.getByLabel('Sumber').fill('Insight Instagram, tangkapan layar');
  await result.getByRole('button', { name: 'Simpan kerja sama' }).click();
  await expectPanelClosed(page);
  await expect(page.getByRole('main')).toContainText('Insight Instagram, tangkapan layar, dicatat');

  // Cancelling the expense makes the fee unpaid again, here and in Finance.
  const [placement] = (await data.campaign(campaignId))!.placements.items;
  await data.voidExpense(placement!.expenseId!);
  expect(await data.financeNow()).toEqual(before);
  await open(page, campaignPage(campaignId));
  await expect(page.getByRole('button', { name: `Bayar honor ${name}` })).toBeVisible();
});

test('money of the client pays a fee without touching the net income', async ({ page, data }) => {
  const kol = await data.addKol();
  const campaign = await data.addCampaign({ fund: 'titipan' });
  await data.addPlacement(campaign.id, kol.id, { status: 'tayang', agreedFee: 750_000 });
  const before = await data.financeNow();
  await open(page, campaignPage(campaign.id));
  const pay = await openPanel(page, page.getByRole('button', { name: /^Bayar honor/ }), 'Bayar honor');
  await expect(pay).toContainText('dana titipan klien');
  await pay.getByRole('button', { name: 'Catat pembayaran' }).click();
  await expectPanelClosed(page);
  const after = await data.financeNow();
  expect(after).toMatchObject({ expense: before.expense, net: before.net });
});

test('a creator is archived, brought back and erased', async ({ page, data }) => {
  const kol = await data.addKol({ email: 'kreator@contoh.test', notes: 'Catatan pribadi' });
  await open(page, `/kol/${kol.id}`);
  await (await openPanel(page, page.getByRole('button', { name: 'Arsipkan' }), 'Arsipkan kreator')).getByRole('button', { name: 'Arsipkan' }).click();
  await expectPanelClosed(page);
  await page.getByRole('button', { name: 'Aktifkan lagi' }).click();
  await expect(page.getByRole('button', { name: 'Arsipkan' })).toBeVisible();
  const erase = await openPanel(page, page.getByRole('button', { name: 'Hapus data pribadi' }), 'Hapus data pribadi');
  await erase.getByLabel('Ketik hapus untuk melanjutkan').fill('hapus');
  await erase.getByRole('button', { name: 'Hapus data pribadi' }).click();
  await expectPanelClosed(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Kreator terhapus');
  for (const text of [kol.name, 'kreator@contoh.test', 'Catatan pribadi']) expect(await data.tablesWith(text)).toEqual([]);
});

test('every role gets its own part', async ({ data, as }) => {
  const kol = await data.addKol();
  const campaign = await data.addCampaign();
  const placement = await data.addPlacement(campaign.id, kol.id, { status: 'tayang', agreedFee: 500_000 });
  const input = { name: uniqueName('Kreator'), platforms: [], niches: [] };
  const post = (role: Role, path: string, body: object = {}) =>
    as(role).send('POST', `/api/business/${path}`, { body: { operationId: crypto.randomUUID(), ...body } });
  const pay = (role: Role) =>
    post(role, `kol-placements/${placement.id}/pay`, { expectedRevision: placement.revision, spentOn: todayJakarta(), proofFileId: null });

  for (const path of ['kols', `kols/${kol.id}`, 'kol-campaigns', `kol-campaigns/${campaign.id}`]) {
    expect((await as(null).get(`/api/business/${path}`)).status).toBe(401);
    expect((await as('noGrant').get(`/api/business/${path}`)).status).toBe(403);
    expect((await as('kolView').get(`/api/business/${path}`)).status).toBe(200);
  }
  expect((await as('kolView').create('/api/business/kols', input)).status).toBe(403);
  expect((await as('kolPay').create('/api/business/kols', input)).status).toBe(201);
  expect((await post('kolPay', `kols/${kol.id}/archive`, { expectedRevision: kol.revision })).status).toBe(403);
  expect((await post('kolPay', `kols/${kol.id}/anonymize`)).status).toBe(403);
  for (const role of ['kolView', 'kolNoMoney', 'kolNoPay'] as const) expect((await pay(role)).status).toBe(403);
  expect((await pay('kolPay')).status).toBeLessThan(300);
});

test.describe('Without finance:view', () => {
  test.use({ role: 'kolNoMoney' });
  const SECRET = 7_654_321;
  const MONEY = /"(rates|agreedFee|budget|agreed|paid|remaining)\\?"|7[.,]?654[.,]?321/;

  /** The page as HTML and as the data that a navigation inside the app asks for. */
  async function sourcesOf(path: string): Promise<string[]> {
    const cookie = `${SESSION_COOKIE}=${accountOf('kolNoMoney').token}`;
    const address = `${CC_URL}${path}`;
    const responses = await Promise.all([
      fetch(address, { headers: { cookie } }),
      fetch(`${address}${path.includes('?') ? '&' : '?'}_rsc=1`, { headers: { cookie, rsc: '1' } }),
    ]);
    for (const { status } of responses) expect(status).toBe(200);
    return Promise.all(responses.map((response) => response.text()));
  }
  function recordAnswers(page: Page): Promise<string>[] {
    const answers: Promise<string>[] = [];
    page.on('response', (response) => {
      if (response.url().includes('/api/business/')) answers.push(response.text().catch(() => ''));
    });
    return answers;
  }

  test('no page or answer holds an amount, and saving without seeing it keeps it', async ({ page, api, data }) => {
    const kol = await data.addKol({ rates: [{ label: '1 Reels', amount: SECRET, validFrom: '2026-12-01' }] });
    const campaign = await data.addCampaign({ budget: SECRET });
    const placement = await data.addPlacement(campaign.id, kol.id, { status: 'tayang', agreedFee: SECRET });
    for (const [path, shown] of [
      ['/kol', kol.name],
      [`/kol/${kol.id}`, kol.name],
      ['/kol?bagian=kampanye', campaign.name],
      [campaignPage(campaign.id), kol.name],
    ] as const) {
      for (const source of await sourcesOf(path)) {
        expect(source).toContain(shown);
        expect(source).not.toMatch(MONEY);
      }
    }
    for (const path of ['kols', `kols/${kol.id}`, 'kol-campaigns', `kol-campaigns/${campaign.id}`]) {
      const { status, body } = await api.get(`/api/business/${path}`);
      expect(status).toBe(200);
      expect(JSON.stringify(body)).not.toMatch(MONEY);
    }

    const answers = recordAnswers(page);
    await open(page, `/kol/${kol.id}`);
    const person = await openPanel(page, page.getByRole('button', { name: 'Ubah kreator' }), 'Ubah kreator');
    await expect(person.getByText(/Tarif/)).toHaveCount(0);
    await person.getByLabel('Kota').fill('Bandung');
    await person.getByRole('button', { name: 'Simpan kreator' }).click();
    await expectPanelClosed(page);
    await open(page, campaignPage(campaign.id));
    await expect(page.getByRole('button', { name: /^Bayar honor/ })).toHaveCount(0);
    const plan = await openPanel(page, page.getByRole('button', { name: 'Ubah kampanye' }), 'Ubah kampanye');
    await expect(plan.getByLabel(/Budget/)).toHaveCount(0);
    await plan.getByLabel('Brief').fill('Brief baru');
    await plan.getByRole('button', { name: 'Simpan kampanye' }).click();
    await expectPanelClosed(page);
    const work = await openPanel(page, page.getByRole('button', { name: /^Ubah atau isi hasil/ }), 'Ubah kerja sama');
    await expect(work.getByLabel(/Honor/)).toHaveCount(0);
    await work.getByLabel('Yang dikerjakan').fill('2 Reels');
    await work.getByRole('button', { name: 'Simpan kerja sama' }).click();
    await expectPanelClosed(page);
    expect(answers.length).toBeGreaterThan(2);
    for (const answer of await Promise.all(answers)) expect(answer).not.toMatch(MONEY);

    expect((await data.kol(kol.id))!.kol).toMatchObject({ city: 'Bandung', rates: [{ amount: SECRET }] });
    const stored = (await data.campaign(campaign.id))!;
    expect(stored.campaign).toMatchObject({ brief: 'Brief baru', budget: SECRET });
    expect(stored.placements.items).toMatchObject([{ id: placement.id, deliverable: '2 Reels', agreedFee: SECRET }]);
    const refused = await api.change(`/api/business/kols/${kol.id}`, 2, { name: kol.name, platforms: [], niches: [], rates: [] });
    expect(refused).toMatchObject({ status: 403, body: { code: 'finance_required' } });
  });
});

test.describe('On a phone', () => {
  test.use({ viewport: { width: 375, height: 800 } });
  test('the creators and a campaign fit', async ({ page, data }) => {
    const kol = await data.addKol();
    const campaign = await data.addCampaign({ budget: 1_000_000 });
    await data.addPlacement(campaign.id, kol.id, { status: 'tayang', agreedFee: 1_500_000 });
    for (const path of ['/kol', `/kol/${kol.id}`, '/kol?bagian=kampanye', campaignPage(campaign.id)]) {
      await open(page, path);
      await expectNoSidewaysScroll(page);
    }
  });
});
