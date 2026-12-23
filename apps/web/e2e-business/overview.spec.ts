import crypto from 'node:crypto';
import type { Page } from '@playwright/test';
import { formatRupiah, periodOf, shiftDate, todayJakarta } from '@colonyhub/content/business';
import { getPostgresDb, listExpenseCategories, saveExpense, saveInvoiceDraft } from '@colonyhub/db';
import { actorOf, done } from './data';
import { expect, expectNoSidewaysScroll, open, test, uniqueName } from './fixtures';
import { CC_URL, SERVER_ENV } from './settings';

const inDays = (days: number) => shiftDate(todayJakarta(), { days });
const attention = (page: Page) => page.getByRole('region', { name: 'Perlu ditangani' });
/** Other tests leave records too, so a group can be folded. */
async function unfold(page: Page) {
  const buttons = attention(page).getByRole('button', { name: /^Lihat semua/ });
  while ((await buttons.count()) > 0) await buttons.first().click();
}

test('superadmin sees what needs them today, and every row leads to its record', async ({ page, api, data }) => {
  const lead = await data.addLead({ nextActionOn: todayJakarta() });
  const project = await data.addProject();
  const late = await data.addDeliverable(project.id, { dueOn: inDays(-2) });
  const renewal = await data.addRenewal({ expiresOn: inDays(3) });
  const line = { kind: 'jasa' as const, unit: 'creative' as const, description: 'Logo', quantity: 1, unitPrice: 7_654_321, discount: 0 };
  const invoiceClient = await data.addClient();
  await done(saveInvoiceDraft({ clientId: invoiceClient.id, lines: [line] }, actorOf('superadmin'), crypto.randomUUID()));
  const [category] = await listExpenseCategories();
  const expense = {
    spentOn: todayJakarta(),
    categoryKey: category!.key,
    description: 'Langganan alat',
    amount: 1_234_567,
    fund: 'bisnis' as const,
  };
  await done(saveExpense(expense, actorOf('superadmin'), crypto.randomUUID()));
  const sent = await data.addProposal();
  const { rawToken } = await data.sendProposal(sent);
  await data.answer(rawToken, 'revisi', 'Harga lain');

  await open(page, '/');
  const date = new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(date.format(new Date()));

  // The same figures as the Finance API gives.
  const { body } = await api.get(`/api/business/finance/summary?period=${periodOf(todayJakarta())}`);
  expect(body.value.expense.current).toBeGreaterThanOrEqual(1_234_567);
  const cards = page.getByRole('region', { name: 'Ringkasan bulan ini' });
  for (const [title, figure] of [
    ['Pemasukan', 'income'],
    ['Pengeluaran', 'expense'],
    ['Bersih', 'net'],
    ['Belum dibayar', 'outstanding'],
  ] as const) {
    const amount = formatRupiah(body.value[figure].current).replaceAll(' ', ' ');
    await expect(cards.getByRole('article', { name: title })).toContainText(amount);
  }

  await unfold(page);
  const group = (name: string) => attention(page).getByRole('region', { name });
  await expect(group('Terlambat').getByRole('link', { name: late.title })).toContainText('Terlambat 2 hari');
  await expect(group('Hari ini').getByRole('link', { name: invoiceClient.name })).toContainText('Draft invoice belum diterbitkan');
  await expect(group('Mendatang').getByRole('link', { name: renewal.name })).toContainText('3 hari lagi');
  await expect(attention(page)).not.toContainText(/7[.,]?654/);
  await expect(page.getByRole('region', { name: 'Jawaban klien' })).toContainText('meminta revisi proposal');
  await expect(page.getByRole('region', { name: 'Proyek berjalan' })).toContainText('Discover');
  await expect(page.getByRole('region', { name: /^Insights menunggu review/ })).toBeVisible();

  // With the keyboard, straight to the lead itself.
  await group('Hari ini').getByRole('link', { name: lead.clientName }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: lead.clientName })).toBeVisible();
  await open(page, '/');
  await unfold(page);
  await group('Terlambat').getByRole('link', { name: late.title }).click();
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
});

test.describe('someone who runs projects without Finance', () => {
  test.use({ role: 'projectsNoMoney' });

  test('gets projects only, in a group that unfolds', async ({ page, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const lead = await data.addLead({ nextActionOn: todayJakarta() });
    const project = await data.addProject();
    for (let n = 0; n < 9; n += 1) await data.addDeliverable(project.id, { dueOn: todayJakarta(), title: `Logo ${n}` });
    await open(page, '/');
    const group = attention(page).getByRole('region', { name: 'Hari ini' });
    await expect(group.getByRole('link')).toHaveCount(8);
    const more = group.getByRole('button', { name: /^Lihat semua/ });
    await more.click();
    expect(await group.getByRole('link').count()).toBeGreaterThan(8);
    await expect(group.getByRole('button', { name: /^Tampilkan lebih sedikit/ })).toBeFocused();
    await expectNoSidewaysScroll(page);

    await expect(page.getByRole('region', { name: 'Proyek berjalan' })).toBeVisible();
    await expect(page.getByRole('region', { name: 'Ringkasan bulan ini' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: /^Insights/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '+ Catat prospek' })).toHaveCount(0);
    await expect(attention(page)).not.toContainText(/invoice|Penjadwal|Tindak lanjut/);
    await expect(attention(page)).not.toContainText(lead.clientName);
  });
});

test.describe('an article editor', () => {
  test.use({ role: 'insightsEditor' });

  test('gets Insights only, without empty boxes', async ({ page }) => {
    await open(page, '/');
    await expect(page.getByRole('region', { name: /^Insights menunggu review/ })).toBeVisible();
    await expect(page.locator('main .cc-card')).toHaveCount(1);
  });
});

test('a part that fails leaves the others, and can be tried again', async ({ page, data }) => {
  const name = uniqueName('Proyek');
  await data.addProject({ name, dueOn: todayJakarta() });
  const sql = getPostgresDb().$client;
  await sql`ALTER TABLE renewals RENAME TO renewals_away`;
  try {
    await open(page, '/');
    await expect(attention(page)).toContainText('Bagian ini tidak bisa dimuat.');
    await expect(page.getByRole('region', { name: 'Proyek berjalan' })).toContainText('Discover');
  } finally {
    await sql`ALTER TABLE renewals_away RENAME TO renewals`;
  }
  await attention(page).getByRole('button', { name: /^Coba lagi/ }).click();
  await expect(attention(page).getByRole('region', { name: 'Hari ini' })).toBeVisible();
  await unfold(page);
  await expect(attention(page)).toContainText(name);
});

test('the scheduler shows its last run, and the morning email is a choice', async ({ page }) => {
  await open(page, '/account');
  const option = page.getByRole('checkbox', { name: 'Kirim ringkasan pagi' });
  await expect(option).not.toBeChecked();
  await option.check();
  await expect(page.getByText('Ringkasan pagi aktif.')).toBeVisible();
  await page.reload();
  await expect(option).toBeChecked();

  // Without a mail service the daily jobs still succeed.
  const headers = { authorization: `Bearer ${SERVER_ENV.CRON_SECRET}` };
  for (let n = 0; n < 3; n += 1) {
    const run = await fetch(`${CC_URL}/api/cron/business-daily`, { method: 'POST', headers });
    expect(await run.json()).toMatchObject({ ok: true, jobs: { 'morning-digest': { sent: 0 } } });
  }
  await open(page, '/settings');
  const card = page.getByRole('region', { name: 'Penjadwal' });
  await expect(card).toContainText('Pekerjaan harian');
  await expect(card).toContainText('Sukses');
  await expect(card).toContainText(/pukul \d{2}\.\d{2} WIB/);
  await expect(card).not.toContainText('26 jam');
  await open(page, '/account');
  await option.uncheck();
  await expect(page.getByText('Ringkasan pagi dimatikan.')).toBeVisible();
});
