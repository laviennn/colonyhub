import type { Locator, Page } from '@playwright/test';
import { periodOf, todayJakarta } from '@colonyhub/content/business';
import { expect, expectNoSidewaysScroll, expectPanelClosed, noticeOf, open, openPanel, test, uniqueName } from './fixtures';

const button = (place: Page | Locator, name: string) => place.getByRole('button', { name, exact: true });
const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });
const amountOf = async (page: Page, name: string) => {
  const text = await card(page, name).locator('.cc-fin-amount').innerText();
  return Number(text.replace(/\D/g, '')) * (/^[−-]/.test(text) ? -1 : 1);
};
/** The app and the tests may use another kind of space or minus. */
const plain = async (place: Locator) => (await place.innerText()).replace(/\s+/g, ' ');

const today = todayJakarta();
const F1_YEAR = Number(today.slice(0, 4)) - 1;

/** The four figures of this month as they are now. Other tests add to them, so a test compares. */
async function figures(page: Page) {
  await open(page, '/finance');
  const [income, expense, net, open_] = await Promise.all(
    ['Pemasukan', 'Pengeluaran', 'Bersih', 'Belum dibayar'].map((name) => amountOf(page, name)),
  );
  return { income: income!, expense: expense!, net: net!, outstanding: open_! };
}

test.beforeAll(async ({ database }) => {
  await database.fillProfile();
});

test('F1 on the screen: the cards, the comparison, the breakdowns and what is behind them', async ({ page, data }, info) => {
  await data.addF1(F1_YEAR);
  await open(page, `/finance?bulan=${F1_YEAR}-02`);
  expect(await plain(card(page, 'Pemasukan'))).toMatch(/Rp12\.300\.000.*\+Rp2\.300\.000.*\+23,0% dari Jan/);
  expect(await plain(card(page, 'Pengeluaran'))).toMatch(/Rp500\.000.*−Rp1\.500\.000.*−75,0% dari Jan/);
  expect(await plain(card(page, 'Bersih'))).toMatch(/Rp11\.800\.000.*\+Rp3\.800\.000.*\+47,5% dari Jan.*masuk − keluar/);
  expect(await plain(card(page, 'Belum dibayar'))).toMatch(
    /Rp4\.000\.000.*−Rp4\.000\.000.*−50,0% dari Jan.*1 invoice, 1 terlambat/,
  );
  await expect(page.getByRole('region', { name: 'Dana titipan' })).toContainText('Saldo Rp500.000');

  const parts = page.getByRole('region', { name: 'Rincian Pemasukan' });
  await expect(parts.getByRole('row', { name: /Strategy/ })).toContainText('Rp9.800.000');
  await expect(parts.getByRole('row', { name: /Growth/ })).toContainText('Rp2.500.000');
  await expect(parts.getByRole('row').last()).toContainText('Rp12.300.000');
  await page.screenshot({ path: info.outputPath('f1.png'), fullPage: true });

  await parts.getByRole('row', { name: /Strategy/ }).getByRole('link').click();
  const list = page.getByRole('region', { name: 'Invoice', exact: true });
  await expect(list.getByRole('listitem')).toHaveCount(1);
  await expect(list.getByRole('listitem')).toContainText('Rp9.800.000');

  await button(page, 'Lihat sebagai tabel').click();
  await expect(page.getByRole('row', { name: new RegExp(`Feb ${F1_YEAR}`) })).toContainText('Rp11.800.000');
});

test('a milestone is billed, issued, paid in two parts with withheld tax, and the cards follow', async ({ page, api, data }) => {
  const before = await figures(page);
  const project = await data.addProject();
  const { id: milestoneId } = await data.addMilestone(project.id, { amount: 10_000_000 });
  const billed = await api.send('POST', `/api/business/milestones/${milestoneId}/invoice`, {
    body: { operationId: crypto.randomUUID() },
  });
  expect(billed.status).toBe(201);
  const { id } = billed.body.value;

  await open(page, `/finance/invoices/${id}?periksa=1`);
  await expect(page.getByText('Periksa barisnya.')).toBeVisible();
  // An unsaved change is saved on the way to issuing.
  await page.getByLabel('Uraian').fill('Desain website');
  await button(page, 'Terbitkan…').click();
  const issue = page.getByRole('dialog', { name: 'Terbitkan invoice' });
  await button(issue, 'Terbitkan').click();
  await expect(noticeOf(page)).toContainText('Invoice terbit.');
  await expectPanelClosed(page);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^INV/);
  await expect(page.getByText('Desain website')).toBeVisible();

  const first = await openPanel(page, button(page, 'Catat pembayaran'), 'Catat pembayaran');
  await expect(first.getByLabel('Uang yang diterima (Rp)')).toHaveValue('10.000.000');
  await first.getByLabel('Uang yang diterima (Rp)').fill('4.000.000');
  await button(first, 'Simpan pembayaran').click();
  await expectPanelClosed(page);
  await expect(page.locator('.cc-client-head .cc-badge')).toHaveText('Dibayar sebagian');
  let now = await figures(page);
  expect(now).toEqual({
    income: before.income + 4_000_000,
    expense: before.expense,
    net: before.net + 4_000_000,
    outstanding: before.outstanding + 6_000_000,
  });

  await open(page, `/finance/invoices/${id}`);
  const last = await openPanel(page, button(page, 'Catat pembayaran'), 'Catat pembayaran');
  await last.getByLabel('Ada pajak yang dipotong klien').check();
  await last.getByLabel('Pajak yang dipotong (Rp)').fill('200.000');
  await expect(last.getByLabel('Uang yang diterima (Rp)')).toHaveValue('5.800.000');
  await expect(last.getByText('Diterima dan dipotong: Rp6.000.000')).toBeVisible();
  await button(last, 'Simpan pembayaran').click();
  await expectPanelClosed(page);
  await expect(page.locator('.cc-client-head .cc-badge')).toHaveText('Lunas');
  now = await figures(page);
  expect(now).toEqual({
    income: before.income + 9_800_000,
    expense: before.expense,
    net: before.net + 9_800_000,
    outstanding: before.outstanding,
  });

  await open(page, `/finance/invoices/${id}/print`);
  const paper = page.locator('.pd');
  await expect(paper).toContainText('Lunas');
  await expect(paper).toContainText('Pajak yang Anda potong');
});

test('the paper of an open invoice says what is left and where to pay, also after the profile changes', async ({ page, data }) => {
  const { id } = await data.addIssued({ lines: [data.invoiceLine(8_000_000)] });
  await data.addPayment(id, today, 3_000_000);
  await data.fillProfile({ bankAccounts: [{ bank: 'Bank Lain', number: '999', holder: 'PT Contoh Satu' }] });
  await open(page, `/finance/invoices/${id}/print`);
  await expect(page.getByText('Rp5.000.000').first()).toBeVisible();
  await expect(page.getByText('1234567890')).toBeVisible();
  await expect(page.getByText('Bank Lain')).toHaveCount(0);
  await data.fillProfile();
});

test('an invoice is made by hand, and a wrong one is cancelled and copied', async ({ page, data }) => {
  const client = await data.addClient();
  await open(page, `/clients/${client.id}`);
  await page.getByRole('link', { name: '+ Buat invoice' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Buat invoice');
  await expect(page.getByText(client.name)).toBeVisible();
  await button(page, 'Simpan draft').click();
  await expect(page.getByText('Periksa lagi isian yang ditandai.')).toBeVisible();
  await page.getByLabel('Uraian').fill('Desain logo');
  await page.getByLabel('Unit', { exact: true }).selectOption('creative');
  await page.getByLabel('Harga satuan (Rp)').fill('1.500.000');
  await expect(page.getByText('Total Rp1.500.000')).toBeVisible();
  await button(page, 'Simpan draft').click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Draft invoice');

  const dialog = await openPanel(page, button(page, 'Batalkan draft'), 'Batalkan draft');
  await button(dialog, 'Batalkan draft').click();
  await expect(dialog.getByText('Wajib diisi.')).toBeVisible();
  await dialog.getByLabel('Alasan').fill('Salah klien');
  await button(dialog, 'Batalkan draft').click();
  await expect(page.getByText('Alasan: Salah klien')).toBeVisible();
  await button(page, 'Duplikat sebagai draft').click();
  await expect(page.getByLabel('Uraian')).toHaveValue('Desain logo');
});

test('an expense is recorded, corrected, and the old one points to its replacement', async ({ page }) => {
  const before = await figures(page);
  const name = uniqueName('Hosting');
  await page.getByRole('navigation', { name: 'Daftar Finance' }).getByRole('link', { name: 'Pengeluaran' }).click();
  const added = await openPanel(page, button(page, '+ Catat pengeluaran'), 'Catat pengeluaran');
  await added.getByLabel('Nominal (Rp)').fill('250.000');
  await expect(added.getByText('Rp250.000')).toBeVisible();
  await added.getByLabel('Kategori').selectOption('tools');
  await added.getByLabel('Keterangan').fill(name);
  await button(added, 'Simpan pengeluaran').click();
  await expectPanelClosed(page);
  await expect.poll(() => amountOf(page, 'Pengeluaran')).toBe(before.expense + 250_000);

  const row = page.getByRole('listitem').filter({ hasText: name });
  const fixed = await openPanel(page, row.getByRole('button', { name: /^Perbaiki/ }), 'Perbaiki pengeluaran');
  await fixed.getByLabel('Alasan perbaikan').fill('Kurang satu nol');
  await fixed.getByLabel('Nominal (Rp)').fill('2.500.000');
  await button(fixed, 'Simpan perbaikan').click();
  await expectPanelClosed(page);
  await expect.poll(() => amountOf(page, 'Pengeluaran')).toBe(before.expense + 2_500_000);

  await page.getByLabel('Status', { exact: true }).selectOption('batal');
  await expect(row).toContainText('Alasan: Kurang satu nol');
  const next = await openPanel(page, row.getByRole('button', { name: /^Lihat penggantinya/ }), 'Catatan pengganti');
  await expect(next).toContainText('Rp2.500.000');
});

test('a retainer is made and activated', async ({ page, data }) => {
  const client = await data.addClient();
  const name = uniqueName('Kelola media sosial');
  await open(page, '/finance?daftar=retainer');
  const panel = await openPanel(page, button(page, '+ Tambah retainer'), 'Tambah retainer');
  await panel.getByLabel('Klien', { exact: true }).fill(client.name);
  await button(panel, client.name).click();
  await panel.getByLabel('Nama retainer').fill(name);
  await panel.getByLabel('Uraian').fill('Konten bulanan');
  await panel.getByLabel('Unit', { exact: true }).selectOption('social');
  await panel.getByLabel('Harga satuan (Rp)').fill('3.000.000');
  await button(panel, 'Simpan retainer').click();
  await expectPanelClosed(page);
  const row = page.getByRole('listitem').filter({ hasText: name });
  await expect(row).toContainText('Rp3.000.000');
  const dialog = await openPanel(page, row.getByRole('button', { name: /^Aktifkan/ }), 'Aktifkan retainer');
  await button(dialog, 'Aktifkan').click();
  await expectPanelClosed(page);
  await expect(row.locator('.cc-badge')).toHaveText('Aktif');
});

test.describe('Who may do what', () => {
  test.describe('with view and create', () => {
    test.use({ role: 'financeCreate' });
    test('drafts and expenses can be made, and nothing can be decided', async ({ page, api, data }) => {
      const { id, revision, clientId } = await data.addInvoice();
      const issued = await data.addIssued();
      const expense = await data.addExpense();
      const spent = { spentOn: today, categoryKey: 'tools', amount: 5_000, description: 'Uji', fund: 'bisnis' };
      expect((await api.create('/api/business/invoices', { clientId, lines: [data.invoiceLine(1_000)] })).status).toBe(201);
      expect((await api.create('/api/business/expenses', spent)).status).toBe(201);
      const refused: [string, object][] = [
        [`invoices/${id}/issue`, { expectedRevision: revision, patch: { issueOn: today, dueOn: today } }],
        [`invoices/${issued.id}/payments`, { input: { receivedOn: today, cashAmount: 1_000, withheldAmount: 0, method: 'transfer' } }],
        [`invoices/${issued.id}/void`, { expectedRevision: issued.revision, reason: 'Uji' }],
        [`invoices/${issued.id}/write-off`, { expectedRevision: issued.revision, writeOff: { writtenOffOn: today, reason: 'Uji' } }],
        [`expenses/${expense.id}/void`, { expectedRevision: expense.revision, reason: 'Uji' }],
        [`expenses/${expense.id}/replace`, { expectedRevision: expense.revision, patch: { ...spent, reason: 'Uji' } }],
      ];
      for (const [path, body] of refused) {
        const { status } = await api.send('POST', `/api/business/${path}`, { body: { operationId: crypto.randomUUID(), ...body } });
        expect(status, path).toBe(403);
      }

      await open(page, `/finance/invoices/${id}`);
      await expect(button(page, 'Simpan draft')).toBeVisible();
      await expect(button(page, 'Terbitkan…')).toHaveCount(0);
      await expect(button(page, 'Batalkan draft')).toHaveCount(0);
      await open(page, `/finance/invoices/${issued.id}`);
      await expect(button(page, 'Catat pembayaran')).toHaveCount(0);
      await expect(page.getByRole('region', { name: 'Tindakan lain' })).toHaveCount(0);
      await open(page, '/finance?daftar=pengeluaran');
      await expect(button(page, '+ Catat pengeluaran')).toBeVisible();
      await expect(page.getByRole('button', { name: /^(Perbaiki|Batalkan)/ })).toHaveCount(0);
    });
  });

  test.describe('without Finance', () => {
    test.use({ role: 'clientsView' });
    test('no page, no amount and no proof is open', async ({ page, api, as, data }) => {
      const invoice = await data.addIssued({ lines: [data.invoiceLine(7_654_321)] });
      expect((await api.get('/api/business/finance/summary')).status).toBe(403);
      expect((await api.get(`/api/business/invoices/${invoice.id}`)).status).toBe(403);
      await open(page, `/clients/${invoice.clientId}`);
      await expect(page.getByRole('heading', { name: 'Perpanjangan' })).toBeVisible();
      expect(await page.content()).not.toContain('7654321');
      await expect(page.getByRole('heading', { name: 'Invoice' })).toHaveCount(0);

      const proof = await as('superadmin').uploadProof();
      await data.addExpense({ proofFileId: proof });
      expect((await as('financeView').get(`/api/business/files/${proof}`)).status).toBe(200);
      expect((await api.get(`/api/business/files/${proof}`)).status).toBe(403);
    });
  });
});

for (const width of [375, 1280]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test(`overview, invoice and paper fit ${width} px, ${colorScheme}`, async ({ page, data }, info) => {
      await page.setViewportSize({ width, height: 900 });
      await page.addInitScript((theme) => localStorage.setItem('colonyhub_cc_theme', theme), colorScheme);
      const { id } = await data.addIssued({ lines: [data.invoiceLine(9_999_999_999)] });
      await data.addPayment(id, today, 1_000_000);
      const draft = await data.addInvoice();
      const pages = {
        overview: `/finance?bulan=${F1_YEAR}-02`,
        'this-month': `/finance?bulan=${periodOf(today)}&rincian=kategori&daftar=pengeluaran`,
        retainer: '/finance?daftar=retainer',
        invoice: `/finance/invoices/${id}`,
        draft: `/finance/invoices/${draft.id}`,
        paper: `/finance/invoices/${id}/print`,
      };
      for (const [name, path] of Object.entries(pages)) {
        await open(page, path);
        await expectNoSidewaysScroll(page);
        await page.screenshot({ path: info.outputPath(`${name}.png`), fullPage: true });
      }
      await open(page, '/finance');
      for (const amount of await page.locator('.cc-fin-amount').all()) {
        expect(await amount.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
      }
      await expect(page.locator('html')).toHaveAttribute('data-theme', colorScheme);
    });
  }
}
