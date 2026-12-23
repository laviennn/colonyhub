import type { Locator, Page } from '@playwright/test';
import { shiftDate, todayJakarta } from '@colonyhub/content/business';
import { startCommandCenter, type OwnServer } from '../e2e/own-server';
import {
  expect,
  expectNoSidewaysScroll,
  expectPanelClosed,
  loseNextAnswer,
  noticeOf,
  open,
  openPanel,
  test,
  uniqueName,
  uniqueWhatsapp,
} from './fixtures';
import { databaseUrl } from './settings';

const LEADS = '/api/business/leads';
const addLeadButton = (page: Page) => page.getByRole('button', { name: '+ Catat prospek' });
const saveLeadButton = (panel: Locator) => panel.getByRole('button', { name: 'Simpan prospek' });
const cardOf = (page: Page, name: string) => page.locator('.cc-lead-card').filter({ hasText: name });

async function fillQuickLead(panel: Locator, { name, need = 'Website perusahaan' }: { name: string; need?: string }) {
  await panel.getByLabel('Nama', { exact: true }).fill(name);
  await panel.getByLabel('WhatsApp atau email').fill(uniqueWhatsapp());
  await panel.getByRole('radio', { name: 'Instagram' }).check();
  await panel.getByRole('checkbox', { name: 'Build' }).check();
  await panel.getByLabel('Kebutuhan singkat').fill(need);
}

/** The addresses of the changes the page sends from now on. */
function watchChanges(page: Page, method = 'POST', path = LEADS): string[] {
  const seen: string[] = [];
  page.on('request', (request) => {
    if (request.method() === method && new URL(request.url()).pathname === path) seen.push(request.url());
  });
  return seen;
}

test.describe('Leads', () => {
  test('375px: a lead is written down and moved until it is lost', async ({ page, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    const name = uniqueName();
    await open(page, '/clients');
    await expectNoSidewaysScroll(page);

    const form = await openPanel(page, addLeadButton(page), 'Catat prospek');
    await fillQuickLead(form, { name, need: 'Website dan SEO' });
    await expectNoSidewaysScroll(page);
    await saveLeadButton(form).click();
    await expect(noticeOf(page)).toContainText(`Prospek ${name} tersimpan.`);
    await expectPanelClosed(page);
    const stages = page.getByRole('group', { name: 'Tahap prospek' });
    const card = cardOf(page, name);
    await stages.getByRole('button', { name: /^Baru \(/ }).click();
    await expect(card).toContainText('Website dan SEO');
    await expect(card).toContainText('Instagram · Build');
    await expect(card).toContainText('besok');

    const openMove = () => openPanel(page, card.getByRole('button', { name: 'Pindahkan' }), `Pindahkan ${name}`);
    for (const stage of ['Dihubungi', 'Konsultasi', 'Proposal']) {
      const dialog = await openMove();
      // The next stage is already chosen, so the usual step takes one tap.
      await expect(dialog.getByRole('radio', { name: stage })).toBeChecked();
      await dialog.getByRole('button', { name: 'Pindahkan' }).click();
      await expect(noticeOf(page)).toContainText(`${name} dipindahkan ke ${stage}.`);
      await expectPanelClosed(page);
      await stages.getByRole('button', { name: new RegExp(`^${stage} \\(`) }).click();
      await expect(page.locator(`[data-stage="${stage.toLowerCase()}"]`)).toContainText(name);
    }

    const dialog = await openMove();
    await dialog.getByRole('radio', { name: 'Kalah' }).check();
    await dialog.getByRole('button', { name: 'Pindahkan' }).click();
    const reason = dialog.getByLabel('Alasan kalah');
    await expect(dialog).toContainText('Wajib diisi.');
    await expect(reason).toBeFocused();
    await reason.fill('Anggaran belum cocok');
    await dialog.getByRole('button', { name: 'Pindahkan' }).click();
    await expectPanelClosed(page);
    await stages.getByRole('button', { name: /^Kalah \(/ }).click();
    await expect(card).toContainText('Alasan: Anggaran belum cocok');
    await expectNoSidewaysScroll(page);

    const [stored, ...others] = await data.leadsNamed(name);
    expect(others).toEqual([]);
    expect(stored).toMatchObject({ stage: 'kalah', reachedStage: 'proposal', lostReason: 'Anggaran belum cocok' });
  });

  test('a client name with HTML in it is shown as text', async ({ page, data }) => {
    const name = `<img src=x onerror=alert(1)> ${uniqueName('Contoh')}`;
    await open(page, '/clients');
    const form = await openPanel(page, addLeadButton(page), 'Catat prospek');
    await fillQuickLead(form, { name });
    await saveLeadButton(form).click();
    await expect(noticeOf(page)).toContainText(name);
    await expectPanelClosed(page);
    await expect(cardOf(page, name).getByRole('heading')).toHaveText(name);

    const panel = await openPanel(page, page.getByRole('button', { name, exact: true }), name);
    await panel.getByRole('link', { name: 'Buka data klien' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    expect(await data.leadsNamed(name)).toHaveLength(1);
  });

  test('a double click on save stores one lead', async ({ page, data }) => {
    const name = uniqueName();
    await open(page, '/clients');
    // Slow enough for the second click to arrive while the first request is on its way.
    await page.route(`**${LEADS}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.continue();
    });
    const sent = watchChanges(page);
    const form = await openPanel(page, addLeadButton(page), 'Catat prospek');
    await fillQuickLead(form, { name });
    await saveLeadButton(form).dblclick();
    await expect(noticeOf(page)).toContainText(`Prospek ${name} tersimpan.`);
    await expectPanelClosed(page);
    await expect(cardOf(page, name)).toHaveCount(1);
    expect(sent).toHaveLength(1);
    expect(await data.leadsNamed(name)).toHaveLength(1);
  });

  test('a lost answer and a corrected retry store one lead', async ({ page, data }) => {
    const name = uniqueName();
    await open(page, '/clients');
    await loseNextAnswer(page, `**${LEADS}`);
    const sent = watchChanges(page);
    const form = await openPanel(page, addLeadButton(page), 'Catat prospek');
    await fillQuickLead(form, { name, need: 'Isian pertama' });
    await saveLeadButton(form).click();
    await expect(form.getByRole('alert')).toContainText('belum tentu tersimpan');

    await form.getByLabel('Kebutuhan singkat').fill('Isian kedua');
    await saveLeadButton(form).click();
    await expect(form.getByRole('alert')).toContainText('Isian pertama sudah tersimpan');
    await expect(form.getByLabel('Kebutuhan singkat')).toHaveValue('Isian kedua');
    expect(sent).toHaveLength(2);
    expect((await data.leadsNamed(name)).map(({ title }) => title)).toEqual(['Isian pertama']);

    await form.getByRole('button', { name: 'Muat ulang halaman' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(cardOf(page, name)).toContainText('Isian pertama');
  });

  test('a change by someone else keeps the typed text and is not overwritten unseen', async ({ page, data }) => {
    const lead = await data.addLead();
    await open(page, '/clients');
    const panel = await openPanel(page, page.getByRole('button', { name: lead.clientName, exact: true }), lead.clientName);
    await panel.getByRole('button', { name: 'Ubah' }).click();
    const need = panel.getByLabel('Kebutuhan', { exact: true });
    await need.fill('Isian saya');
    await data.changeLead(lead.id, { title: 'Isian rekan', nextAction: 'Kirim contoh' });

    await panel.getByRole('button', { name: 'Simpan perubahan' }).click();
    const conflict = panel.getByRole('alert');
    await expect(conflict).toContainText('baru saja diubah orang lain');
    await expect(conflict).toContainText('Isian rekan');
    await expect(need).toHaveValue('Isian saya');
    await expect(panel.getByLabel(/^Tindak lanjut/)).toHaveValue('Kirim contoh');
    expect((await data.lead(lead.id))!.title).toBe('Isian rekan');

    await panel.getByRole('button', { name: 'Simpan perubahan' }).click();
    await expect(panel.getByRole('status').filter({ hasText: 'Perubahan tersimpan.' })).toBeVisible();
    expect(await data.lead(lead.id)).toMatchObject({ title: 'Isian saya', nextAction: 'Kirim contoh' });
  });
});

test.describe('The side panel and the keyboard', () => {
  test('focus goes in, stays in and comes back', async ({ page }) => {
    await open(page, '/clients');
    const opener = addLeadButton(page);
    await opener.focus();
    await page.keyboard.press('Enter');
    const panel = page.getByRole('dialog', { name: 'Catat prospek' });
    const name = panel.getByLabel('Nama', { exact: true });
    await expect(name).toBeFocused();
    await expect(page.locator('.cc-shell')).toHaveAttribute('inert');
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Tab');
      // Between the last and the first field the browser itself has the focus for one step.
      const isInside = () =>
        page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('.cc-panel'));
      expect(await isInside(), `after ${i + 1} times Tab`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expectPanelClosed(page);
    await expect(opener).toBeFocused();
  });

  test('Escape asks before it drops what was typed', async ({ page }) => {
    await open(page, '/clients');
    const opener = addLeadButton(page);
    const panel = await openPanel(page, opener, 'Catat prospek');
    const contact = panel.getByLabel('WhatsApp atau email');
    await contact.fill('0812');
    await expect(contact).toBeFocused();

    await page.keyboard.press('Escape');
    const question = panel.getByRole('alertdialog', { name: 'Isian belum disimpan' });
    const goOn = question.getByRole('button', { name: 'Lanjut mengisi' });
    await expect(goOn).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(question).toHaveCount(0);
    await expect(contact).toBeFocused();
    await expect(contact).toHaveValue('0812');

    await page.keyboard.press('Escape');
    await question.getByRole('button', { name: 'Buang isian' }).click();
    await expectPanelClosed(page);
    await expect(opener).toBeFocused();
  });
});

test.describe('Clients', () => {
  test('personal data is erased from the client page, after a typed confirmation', async ({ page, data }) => {
    const lead = await data.addLead({ need: 'Kebutuhan rahasia' });
    await data.addRenewal({ clientId: lead.clientId, name: 'rahasia.contoh.test' });
    await open(page, `/clients/${lead.clientId}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(lead.clientName);

    const dialog = await openPanel(page, page.getByRole('button', { name: 'Hapus data pribadi' }), 'Hapus data pribadi');
    await expect(dialog).toContainText(lead.clientName);
    const word = dialog.getByLabel('Ketik hapus untuk melanjutkan');
    const confirm = dialog.getByRole('button', { name: 'Hapus data pribadi' });
    await confirm.click();
    await expect(dialog).toContainText('Ketik kata hapus dulu.');
    await expect(word).toBeFocused();
    expect((await data.client(lead.clientId))!.client.anonymizedAt).toBeNull();

    await word.fill('hapus');
    await confirm.click();
    await expect(noticeOf(page)).toContainText('Data pribadi sudah dihapus.');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Klien terhapus');
    await expect(page.locator('main')).not.toContainText(lead.clientName);
    await expect(page.locator('main')).not.toContainText(/rahasia/i);
    await expect(page.getByRole('button', { name: /Ubah|Tambah|Catat|Hapus/ })).toHaveCount(0);
    const stored = JSON.stringify(await data.client(lead.clientId));
    expect(stored).not.toContain(lead.clientName);
    expect(stored).not.toMatch(/rahasia/i);
  });

  test('the renewals tab takes a new end date', async ({ page, data }) => {
    const today = todayJakarta();
    const renewal = await data.addRenewal({ expiresOn: shiftDate(today, { days: -2 }) });
    await open(page, '/clients');
    await page.getByRole('navigation', { name: 'Bagian Prospek & Klien' }).getByRole('link', { name: 'Perpanjangan' }).click();
    const row = page.locator(`[data-renewal="${renewal.id}"]`);
    await expect(row).toContainText('Terlambat 2 hari');

    const dialog = await openPanel(
      page,
      row.getByRole('button', { name: `Sudah diperpanjang ${renewal.name}` }),
      'Sudah diperpanjang',
    );
    const until = dialog.getByLabel('Berlaku sampai');
    const nextYear = shiftDate(renewal.expiresOn, { months: 12 });
    await expect(until).toHaveValue(nextYear);
    const save = dialog.getByRole('button', { name: 'Simpan tanggal baru' });
    await until.fill(renewal.expiresOn);
    await save.click();
    await expect(dialog.getByRole('alert')).toContainText('harus lebih lambat dari tanggal lama');
    await until.fill(nextYear);
    await save.click();
    await expect(noticeOf(page)).toContainText(`${renewal.name} sekarang berlaku sampai`);
    await expectPanelClosed(page);
    await expect(row).not.toContainText('Terlambat');
    await expect(row).toBeFocused();
    expect((await data.renewal(renewal.id))!.expiresOn).toBe(nextYear);
  });
});

test.describe('Permissions', () => {
  const CHANGE_BUTTONS = /Catat|Tambah|Ubah|Pindahkan|Hapus data|Sudah diperpanjang|dicabut/;

  test.describe('view', () => {
    test.use({ role: 'clientsView' });

    test('shows everything without a button to change it, and the API refuses', async ({ page, data, api }) => {
      const lead = await data.addLead();
      const renewal = await data.addRenewal({ clientId: lead.clientId });
      await open(page, '/clients');
      await expect(cardOf(page, lead.clientName)).toBeVisible();
      await expect(page.getByRole('button', { name: CHANGE_BUTTONS })).toHaveCount(0);
      const panel = await openPanel(page, page.getByRole('button', { name: lead.clientName, exact: true }), lead.clientName);
      await expect(panel.getByRole('heading', { name: 'Aktivitas' })).toBeVisible();
      await expect(panel.getByRole('button', { name: CHANGE_BUTTONS })).toHaveCount(0);

      for (const [path, text] of [
        ['/clients?bagian=klien', lead.clientName],
        ['/clients?bagian=perpanjangan', renewal.name],
        [`/clients/${lead.clientId}`, renewal.name],
      ] as const) {
        await open(page, path);
        await expect(page.locator('main')).toContainText(text);
        await expect(page.getByRole('button', { name: CHANGE_BUTTONS })).toHaveCount(0);
      }

      expect((await api.get(LEADS)).status).toBe(200);
      const refused = [
        await api.create(LEADS, data.quickLead()),
        await api.create(`${LEADS}/${lead.id}/activities`, { happenedOn: todayJakarta(), channel: 'email', summary: 'Contoh' }),
        await api.change(`${LEADS}/${lead.id}`, lead.revision, { title: 'Diubah' }),
        await api.change(`/api/business/renewals/${renewal.id}/extend`, renewal.revision, { expiresOn: '2030-01-01' }),
        await api.send('POST', `/api/business/clients/${lead.clientId}/anonymize`, {
          body: { operationId: crypto.randomUUID() },
        }),
      ];
      expect(refused.map(({ status, body }) => [status, body.code])).toEqual(refused.map(() => [403, 'forbidden']));
      expect(await data.lead(lead.id)).toMatchObject({ title: lead.title, revision: lead.revision, activities: [] });
      expect((await data.client(lead.clientId))!.client.anonymizedAt).toBeNull();
    });
  });

  test('view and create may add but not change; view and edit the other way round', async ({ data, as }) => {
    const lead = await data.addLead();
    const rename = { title: 'Kebutuhan baru' };
    const [creator, editor] = [as('clientsCreate'), as('clientsEdit')];
    expect((await creator.create(LEADS, data.quickLead())).status).toBe(201);
    expect((await creator.change(`${LEADS}/${lead.id}`, lead.revision, rename)).status).toBe(403);
    expect((await editor.create(LEADS, data.quickLead())).status).toBe(403);
    expect((await editor.change(`${LEADS}/${lead.id}`, lead.revision, rename)).status).toBe(200);
  });

  test.describe('create', () => {
    test.use({ role: 'clientsCreate' });
    test('has the buttons to add and none to change', async ({ page, data }) => {
      const lead = await data.addLead();
      await open(page, '/clients');
      await expect(addLeadButton(page)).toBeVisible();
      await expect(cardOf(page, lead.clientName)).toBeVisible();
      await expect(page.getByRole('button', { name: /Pindahkan/ })).toHaveCount(0);
    });
  });

  test.describe('edit', () => {
    test.use({ role: 'clientsEdit' });
    test('has the buttons to change and none to add', async ({ page, data }) => {
      const lead = await data.addLead();
      await open(page, '/clients');
      await expect(cardOf(page, lead.clientName).getByRole('button', { name: 'Pindahkan' })).toBeVisible();
      await expect(addLeadButton(page)).toHaveCount(0);
    });
  });

  test.describe('no grant', () => {
    test.use({ role: 'noGrant' });
    test('gets neither the menu, the page nor the data', async ({ page, data, api }) => {
      const lead = await data.addLead();
      for (const path of ['/clients', `/clients/${lead.clientId}`]) {
        await open(page, path);
        await expect(page.getByRole('heading', { name: 'Akses ditolak' })).toBeVisible();
        await expect(page.locator('body')).not.toContainText(lead.clientName);
      }
      await expect(page.locator('.cc-sidebar a[href="/clients"]')).toHaveCount(0);
      expect((await api.get(LEADS)).status).toBe(403);
    });
  });

  test.describe('signed out', () => {
    test.use({ role: null });
    test('goes to the sign-in page', async ({ page, data, api }) => {
      const lead = await data.addLead();
      for (const path of ['/clients', `/clients/${lead.clientId}`]) {
        await open(page, path);
        expect(new URL(page.url()).pathname).toBe('/login');
      }
      const answer = await api.get(LEADS);
      expect([answer.status, answer.body.code]).toEqual([401, 'session_required']);
    });
  });
});

test.describe('With the business suite switched off', () => {
  let server: OwnServer;
  // The same database, so the session is valid there and only the switch can be the reason.
  test.beforeAll(async () => {
    server = await startCommandCenter('business-off', { BUSINESS_SUITE_ENABLED: undefined, DATABASE_URL: databaseUrl });
  });
  test.afterAll(() => server?.stop());

  test('its pages and API do not exist, not even for a superadmin', async ({ page, data }) => {
    const lead = await data.addLead();
    await open(page, `${server.url}/`);
    await expect(page.getByRole('heading', { name: 'Overview' })).toBeVisible();
    await expect(page.locator('a[href="/clients"]')).toHaveCount(0);
    for (const path of ['/clients', `/clients/${lead.clientId}`, LEADS]) {
      expect((await page.goto(`${server.url}${path}`))!.status(), path).toBe(404);
      await expect(page.locator('body')).not.toContainText(lead.clientName);
    }
  });
});
