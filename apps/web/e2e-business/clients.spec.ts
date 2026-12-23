import type { Locator, Page } from '@playwright/test';
import { shiftDate, todayJakarta } from '@colonyhub/content/business';
import { startCommandCenter, type OwnServer } from '../e2e/own-server';
import type { Api } from './api';
import type { Data } from './data';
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
import { SERVER_ENV } from './settings';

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
      await expect(card).toBeVisible();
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
    await expect(card).toBeVisible();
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
    const places: string[] = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press('Tab');
      places.push(
        await page.evaluate(() => {
          const { activeElement } = document;
          if (activeElement?.closest('.cc-panel')) return 'panel';
          return activeElement === document.body ? 'browser' : 'page';
        }),
      );
    }
    // Between the last and the first field the browser itself has the focus for one step, never for two.
    expect(places).not.toContain('page');
    expect(places.join(' ')).not.toContain('browser browser');
    expect(places.filter((place) => place === 'browser').length, 'times round the panel').toBeGreaterThan(0);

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

  type Records = Awaited<ReturnType<typeof addRecords>>;
  async function addRecords(data: Data) {
    const lead = await data.addLead();
    const { clientId, clientName } = lead;
    const renewal = await data.addRenewal({ clientId });
    const access = await data.addAccess(clientId);
    const { client, contacts } = (await data.client(clientId))!;
    return { lead, clientId, clientName, renewal, access, client, contact: contacts[0]! };
  }

  /** Every screen with a text everyone may read and the buttons that change something, by their full name. */
  const screensOf = ({ clientId, clientName, renewal, contact, access }: Records) => [
    { path: '/clients', text: clientName, buttons: ['+ Catat prospek', `Pindahkan ${clientName}`] },
    { path: '/clients?bagian=klien', text: clientName, buttons: ['+ Catat prospek', '+ Tambah klien'] },
    {
      path: '/clients?bagian=perpanjangan',
      text: renewal.name,
      buttons: ['+ Tambah perpanjangan', `Sudah diperpanjang ${renewal.name}`, `Ubah ${renewal.name}`],
    },
    {
      path: `/clients/${clientId}`,
      text: access.holderName,
      buttons: [
        'Ubah klien',
        '+ Tambah kontak',
        `Ubah kontak ${contact.name}`,
        '+ Tambah perpanjangan',
        `Sudah diperpanjang ${renewal.name}`,
        `Ubah ${renewal.name}`,
        '+ Catat akses',
        `Akses dicabut (${access.serviceName}, ${access.holderName})`,
        'Hapus data pribadi',
      ],
    },
  ];
  const LEAD_BUTTONS = ['Catat aktivitas', 'Pindahkan', 'Ubah'];
  const openLead = (page: Page, name: string) =>
    openPanel(page, page.getByRole('button', { name, exact: true }), name);

  /** Every change of this module, valid and in an order in which each one can succeed. */
  const changesOf = ({ lead, clientId, client, renewal, access, contact }: Records, data: Data) => {
    const today = todayJakarta();
    const clientPath = `/api/business/clients/${clientId}`;
    const renewalPath = `/api/business/renewals/${renewal.id}`;
    const newRenewal = { clientId, kind: 'hosting', name: uniqueName('Hosting'), expiresOn: '2030-01-01', payer: 'klien' };
    return [
      (api: Api) => api.create(LEADS, data.quickLead()),
      (api: Api) => api.create(`${LEADS}/${lead.id}/activities`, { happenedOn: today, channel: 'email', summary: 'Contoh' }),
      (api: Api) => api.change(`${LEADS}/${lead.id}`, lead.revision, { title: 'Diubah' }),
      (api: Api) => api.create('/api/business/clients', { name: uniqueName(), kind: 'perusahaan', firstSource: 'iklan' }),
      (api: Api) =>
        api.change(clientPath, client.revision, { name: client.name, kind: 'perorangan', firstSource: client.firstSource }),
      (api: Api) => api.create(`${clientPath}/contacts`, { name: 'Siti Contoh' }),
      (api: Api) => api.change(`${clientPath}/contacts/${contact.id}`, contact.revision, { name: 'Sari Contoh' }),
      (api: Api) => api.create(`${clientPath}/access`, { serviceName: 'Domain', holderName: 'Siti Contoh', grantedOn: today }),
      (api: Api) => api.create(`${clientPath}/access/${access.id}/revoke`, { revokedOn: today }),
      (api: Api) => api.create('/api/business/renewals', newRenewal),
      (api: Api) => api.change(renewalPath, renewal.revision, { ...newRenewal, expiresOn: renewal.expiresOn }),
      (api: Api) => api.change(`${renewalPath}/extend`, renewal.revision + 1, { expiresOn: '2030-01-01' }),
      (api: Api) => api.send('POST', `${clientPath}/anonymize`, { body: { operationId: crypto.randomUUID() } }),
    ];
  };

  /** Sends every change, expects the same refusal each time, and that nothing was stored. */
  async function expectAllRefused(api: Api, data: Data, refusal: [status: number, code: string]) {
    const records = await addRecords(data);
    const before = JSON.stringify([await data.client(records.clientId), await data.counts()]);
    const answers: unknown[] = [];
    for (const change of changesOf(records, data)) {
      const { status, body } = await change(api);
      answers.push([status, body.code]);
    }
    expect(answers).toEqual(answers.map(() => refusal));
    expect(JSON.stringify([await data.client(records.clientId), await data.counts()])).toBe(before);
  }

  test('superadmin has every button and every change succeeds', async ({ page, data, api }) => {
    const records = await addRecords(data);
    for (const { path, text, buttons } of screensOf(records)) {
      await open(page, path);
      await expect(page.locator('main')).toContainText(text);
      for (const name of buttons) await expect(page.getByRole('button', { name, exact: true }), path).toBeVisible();
    }
    await open(page, '/clients');
    const panel = await openLead(page, records.clientName);
    for (const name of LEAD_BUTTONS) await expect(panel.getByRole('button', { name, exact: true })).toBeVisible();

    const statuses: number[] = [];
    for (const change of changesOf(records, data)) statuses.push((await change(api)).status);
    expect(statuses).toEqual([201, 201, 200, 201, 200, 201, 200, 201, 200, 201, 200, 200, 200]);
  });

  test.describe('view', () => {
    test.use({ role: 'clientsView' });

    test('shows everything without a button to change it', async ({ page, data }) => {
      const records = await addRecords(data);
      for (const { path, text, buttons } of screensOf(records)) {
        await open(page, path);
        await expect(page.locator('main')).toContainText(text);
        for (const name of buttons) await expect(page.getByRole('button', { name, exact: true }), path).toHaveCount(0);
        await expect(page.getByRole('button', { name: CHANGE_BUTTONS }), path).toHaveCount(0);
      }
      await open(page, '/clients');
      const panel = await openLead(page, records.clientName);
      await expect(panel.getByRole('heading', { name: 'Aktivitas' })).toBeVisible();
      await expect(panel.getByRole('button', { name: CHANGE_BUTTONS })).toHaveCount(0);
    });

    test('may read, and the API refuses every change', async ({ data, api }) => {
      expect((await api.get(LEADS)).status).toBe(200);
      await expectAllRefused(api, data, [403, 'forbidden']);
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
      await expectAllRefused(api, data, [403, 'forbidden']);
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
      await expectAllRefused(api, data, [401, 'session_required']);
    });
  });
});

test.describe('With the business suite switched off', () => {
  let server: OwnServer;
  // The same database, so the session is valid there and only the switch can be the reason.
  test.beforeAll(async () => {
    server = await startCommandCenter('business-off', { ...SERVER_ENV, BUSINESS_SUITE_ENABLED: '' });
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
