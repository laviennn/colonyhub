import type { Locator, Page } from '@playwright/test';
import { startCommandCenter } from '../e2e/own-server';
import { expect, expectNoSidewaysScroll, expectPanelClosed, noticeOf, open, openPanel, test } from './fixtures';
import { SERVER_ENV } from './settings';

const PROFILE = '/api/business/profile';
const cardOf = (page: Page) => page.getByRole('region', { name: 'Profil bisnis' });
const openForm = (page: Page, button = 'Ubah profil bisnis') =>
  openPanel(page, page.getByRole('button', { name: button }), 'Profil bisnis');
const save = (panel: Locator) => panel.getByRole('button', { name: 'Simpan profil' }).click();
const checkOf = (panel: Locator) => panel.getByRole('region', { name: 'Periksa perubahan rekening' });

test.describe('Business profile', () => {
  test('375px: the first profile is filled in, with a check of the bank account', async ({ page, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await data.clearProfile();
    await open(page, '/settings');
    await expect(cardOf(page)).toContainText('Profil bisnis belum diisi.');
    await expectNoSidewaysScroll(page);

    const panel = await openForm(page, 'Isi profil bisnis');
    await expect(panel.getByLabel('Nama legal')).toBeFocused();
    await save(panel);
    await expect(panel.getByLabel('Nama legal')).toBeFocused();
    await expect(panel).toContainText('Wajib diisi.');

    await panel.getByLabel('Nama legal').fill('PT Contoh Satu');
    await panel.getByLabel('Alamat').fill('Jalan Contoh 1\nJakarta');
    await panel.getByLabel('Email').fill('tagihan@contoh.test');
    await panel.getByLabel('Telepon').fill('021 555 0100');
    await panel.getByRole('button', { name: '+ Tambah rekening' }).click();
    const account = panel.getByRole('group', { name: 'Rekening 1' });
    await expect(account.getByLabel('Bank')).toBeFocused();
    await account.getByLabel('Bank').fill('Bank Contoh');
    await account.getByLabel('Nomor rekening').fill('12');
    await account.getByLabel('Atas nama').fill('PT Contoh Satu');
    // The server says what is wrong with it, so there is nothing to check yet.
    await save(panel);
    await expect(account.getByLabel('Nomor rekening')).toBeFocused();
    await expect(account).toContainText('Nomor rekening tidak valid.');
    await account.getByLabel('Nomor rekening').fill('1234-5678 90');
    await save(panel);

    const check = checkOf(panel);
    await expect(check).toContainText('Ditambah');
    await expect(check).toContainText('Bank Contoh 1234567890');
    await expectNoSidewaysScroll(page);
    expect(await data.profile()).toBeNull();
    await check.getByRole('button', { name: 'Sudah benar, simpan' }).click();
    await expect(noticeOf(page)).toContainText('Profil bisnis tersimpan.');
    await expectPanelClosed(page);
    await expect(cardOf(page)).toContainText('1234567890');
    expect(await data.profile()).toMatchObject({ legalName: 'PT Contoh Satu', address: 'Jalan Contoh 1\nJakarta', revision: 1 });
  });

  test('the check names the account that changes, and other changes need none', async ({ page, data }) => {
    const second = { bank: 'Bank Lain', number: '9876543210', holder: 'PT Contoh Satu' };
    const first = { bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' };
    const { revision } = await data.fillProfile({ bankAccounts: [first, second] });
    await open(page, '/settings');

    const confirmations: unknown[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PATCH') confirmations.push(request.postDataJSON().confirmBankChange);
    });
    let panel = await openForm(page);
    await panel.getByLabel('Telepon').fill('021 555 0199');
    await save(panel);
    await expect(noticeOf(page)).toContainText('Profil bisnis tersimpan.');
    await expectPanelClosed(page);

    panel = await openForm(page);
    await panel.getByRole('group', { name: 'Rekening 2' }).getByLabel('Nomor rekening').fill('9876543211');
    await save(panel);
    const check = checkOf(panel);
    await expect(check.getByRole('listitem')).toHaveCount(1);
    await expect(check).toContainText(/Diubah\s*Sebelumnya\s*Bank Lain 9876543210[\s\S]*Menjadi\s*Bank Lain 9876543211/);
    await expect(check).not.toContainText(first.number);
    await check.getByRole('button', { name: 'Kembali' }).click();
    await expect(panel.getByRole('group', { name: 'Rekening 2' }).getByLabel('Nomor rekening')).toHaveValue('9876543211');
    expect(await data.profile()).toMatchObject({ bankAccounts: [first, second], revision: revision + 1 });

    // Someone else saves another phone number in the meantime.
    await data.fillProfile({ bankAccounts: [first, second], phone: '021 555 0000' });
    await save(panel);
    await check.getByRole('button', { name: 'Sudah benar, simpan' }).click();
    await expect(panel.getByRole('alert')).toContainText('baru saja diubah orang lain');
    await expect(panel.getByLabel('Telepon')).toHaveValue('021 555 0000');
    await save(panel);
    await check.getByRole('button', { name: 'Sudah benar, simpan' }).click();
    await expectPanelClosed(page);
    expect(await data.profile()).toMatchObject({
      phone: '021 555 0000',
      bankAccounts: [first, { ...second, number: '9876543211' }],
      revision: revision + 3,
    });
    expect(confirmations).toEqual([undefined, true, true]);
  });

  test('the API refuses another bank account without the confirmation', async ({ data, api }) => {
    const { revision, ...input } = await data.fillProfile();
    const bankAccounts = [{ ...input.bankAccounts[0]!, number: '1234567899' }];
    const answer = await api.change(PROFILE, revision, { ...input, bankAccounts });
    expect([answer.status, answer.body.code]).toEqual([422, 'bank_change_unconfirmed']);
    expect(await data.profile()).toEqual({ ...input, revision });
  });

  test('closing the panel asks about a removed account', async ({ page, data }) => {
    await data.fillProfile();
    await open(page, '/settings');
    const panel = await openForm(page);
    await panel.getByRole('button', { name: 'Hapus rekening 1' }).click();
    await expect(panel.getByRole('button', { name: '+ Tambah rekening' })).toBeFocused();
    await page.keyboard.press('Escape');
    await panel.getByRole('button', { name: 'Buang isian' }).click();
    await expectPanelClosed(page);
    expect((await data.profile())!.bankAccounts).toHaveLength(1);
  });

  test.describe('every permission in Settings, but no superadmin', () => {
    test.use({ role: 'settingsAll' });
    test('gets neither the panel nor the data', async ({ page, data, api }) => {
      const profile = await data.fillProfile();
      const answers: string[] = [];
      page.on('response', async (response) => answers.push(await response.text().catch(() => '')));
      await open(page, '/settings');
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await expect(cardOf(page)).toHaveCount(0);
      expect(answers.join()).not.toContain('1234567890');
      const { revision, ...input } = profile;
      for (const answer of [await api.get(PROFILE), await api.change(PROFILE, revision, input)]) {
        expect([answer.status, answer.body.code]).toEqual([403, 'forbidden']);
      }
      expect(await data.profile()).toEqual(profile);
    });
  });

  test('does not exist with the business suite switched off', async ({ page, data }) => {
    await data.fillProfile();
    const server = await startCommandCenter('business-off-settings', { ...SERVER_ENV, BUSINESS_SUITE_ENABLED: '' });
    try {
      await open(page, `${server.url}/settings`);
      await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
      await expect(cardOf(page)).toHaveCount(0);
      expect((await page.goto(`${server.url}${PROFILE}`))!.status()).toBe(404);
    } finally {
      await server.stop();
    }
  });
});
