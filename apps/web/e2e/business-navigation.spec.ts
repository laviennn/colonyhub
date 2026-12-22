import { expect, test, type Page } from '@playwright/test';
import { startCommandCenter, type OwnServer } from './own-server';

/** The shared server keeps the business suite off, as production does until the release. */
test.describe('Navigation with the business suite switched on', () => {
  let server: OwnServer;
  test.beforeAll(async () => {
    server = await startCommandCenter('navigation', { BUSINESS_SUITE_ENABLED: '1', LOGIN_RATE_LIMIT: '60' });
  });
  test.afterAll(() => server?.stop());

  async function open(page: Page, who: 'admin' | 'editor', path = '/') {
    const res = await page.request.post(`${server.url}/api/auth/login`, {
      data: { email: `${who}@colonyhub.local`, password: `colonyhub-${who}-dev` },
    });
    expect(res.status()).toBe(200);
    await page.goto(`${server.url}${path}`, { waitUntil: 'networkidle' });
  }

  test('1280x720: every menu is within reach of keyboard and pointer', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, 'admin');
    const sidebar = page.locator('.cc-sidebar');
    const menu = sidebar.locator('.cc-nav');
    await expect(menu.getByRole('link')).toHaveCount(15);
    await expect(menu.getByRole('group', { name: 'Bisnis' }).getByRole('link')).toHaveCount(6);
    await expect(sidebar.getByRole('button', { name: 'Sign out' })).toBeInViewport({ ratio: 1 });

    const changelog = menu.getByRole('link', { name: 'Changelog' });
    await expect(changelog).not.toBeInViewport();
    await menu.getByRole('link', { name: 'Overview' }).focus();
    for (let i = 0; i < 14; i++) await page.keyboard.press('Tab');
    await expect(changelog).toBeFocused();
    await expect(changelog).toBeInViewport({ ratio: 1 });

    await menu.evaluate((element) => element.scrollTo({ top: 0, behavior: 'instant' }));
    await menu.hover();
    await page.mouse.wheel(0, 2000);
    await expect(changelog).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // The next page brings a new sidebar, which must not jump back to the top.
    await menu.getByRole('link', { name: 'KOL' }).click();
    await expect(page.getByRole('heading', { name: 'Butuh database' })).toBeVisible();
    await expect(menu.getByRole('link', { name: 'KOL' })).toHaveAttribute('aria-current', 'page');
    await expect(changelog).toBeInViewport({ ratio: 1 });

    await page.goto(`${server.url}/settings`);
    await expect(menu.getByRole('link', { name: 'Settings', exact: true })).toBeInViewport({ ratio: 1 });
  });

  test('375px: Lainnya opens a sheet that keeps the focus and gives it back', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, 'admin');
    const tabbar = page.locator('.cc-mobile-tabbar');
    await expect(tabbar.locator('.cc-tab-item')).toHaveText(['Overview', 'Klien', 'Proyek', 'Finance', 'Lainnya']);
    const moreButton = tabbar.getByRole('button', { name: 'Lainnya' });
    const sheet = page.getByRole('dialog', { name: 'Menu lainnya' });
    await expect(sheet).toBeHidden();

    await moreButton.focus();
    await page.keyboard.press('Enter');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('navigation').getByRole('link')).toHaveCount(11);
    await expect(sheet.getByRole('link', { name: 'Proposal' })).toBeFocused();
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('Tab');
      expect(
        await page.evaluate(() => document.activeElement === document.body || !!document.activeElement?.closest('.cc-sheet')),
      ).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(moreButton).toBeFocused();

    await moreButton.click();
    await sheet.getByRole('button', { name: 'Tutup' }).click();
    await expect(sheet).toBeHidden();
    await expect(moreButton).toBeFocused();

    await moreButton.click();
    await expect(sheet).toBeVisible();
    await page.mouse.click(180, 30);
    await expect(sheet).toBeHidden();

    await moreButton.click();
    await sheet.getByRole('link', { name: 'KOL' }).click();
    await expect(page).toHaveURL(`${server.url}/kol`);
    await expect(sheet).toBeHidden();
    await expect(moreButton).toHaveAttribute('aria-current', 'true');
    await expect(page.locator('.cc-mobile-topbar-title')).toHaveText('KOL');
  });

  test('the page is usable again when the window grows while the sheet is open', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, 'admin');
    await page.getByRole('button', { name: 'Lainnya' }).click();
    await expect(page.locator('main')).toHaveAttribute('inert');
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect(page.locator('main')).not.toHaveAttribute('inert');
    await page.getByRole('link', { name: '+ New Article' }).click();
    await expect(page).toHaveURL(`${server.url}/articles/new`);
  });

  test('reduced motion: the sheet opens and closes at once', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, 'admin');
    const moving = () =>
      page.locator('.cc-sheet').evaluate((sheet) => sheet.getAnimations({ subtree: true }).length);
    await page.getByRole('button', { name: 'Lainnya' }).click();
    expect(await moving()).toBe(0);
    await expect(page.getByRole('dialog', { name: 'Menu lainnya' })).toBeInViewport({ ratio: 1 });
    await page.keyboard.press('Escape');
    expect(await moving()).toBe(0);
  });

  test('a role without business grants sees and opens none of them', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await open(page, 'editor');
    await expect(page.locator('.cc-tab-item')).toHaveText(['Overview', 'Insights']);
    await expect(page.locator('.cc-sheet')).toHaveCount(0);
    await page.goto(`${server.url}/finance`);
    await expect(page.getByRole('heading', { name: 'Akses ditolak' })).toBeVisible();
  });
});
