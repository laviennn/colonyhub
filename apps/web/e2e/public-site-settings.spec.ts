import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * Implementation plan 05 (F05): public site settings end to end, against production builds.
 * default → draft (invisible) → publish (SSR HTML, OG/Twitter, hrefs, JSON-LD, llms.txt, both
 * locales, no redeploy) → conflict → restore defaults. Mutations send the Command Center Origin,
 * as a browser would; the guard rejects requests without it.
 */
const CC_URL = `http://127.0.0.1:${process.env.E2E_CC_PORT || '3101'}`;
const ORIGIN = { Origin: CC_URL };
const OLD_DIGITS = '6289675293838';
const NEW_DIGITS = '6281234567890';
const NEW_TITLE = 'colonyhub | Agency for brands that grow "together" <b>';

async function login(request: APIRequestContext, who: 'admin' | 'editor') {
  const res = await request.post(`${CC_URL}/api/auth/login`, {
    data: { email: `${who}@colonyhub.local`, password: `colonyhub-${who}-dev` },
    headers: ORIGIN,
  });
  expect(res.status()).toBe(200);
}

async function snapshot(request: APIRequestContext) {
  const res = await request.get(`${CC_URL}/api/site-settings`);
  expect(res.status()).toBe(200);
  return (await res.json()) as { draft: { revision: number }; pendingChanges: { field: string }[] };
}

function titleOf(html: string) {
  return /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
}

function waNumbers(html: string) {
  return new Set([...html.matchAll(/wa\.me\/(\d+)/g)].map((m) => m[1]));
}

test.describe.serial('Public site settings: Command Center → colonyhub.id', () => {
  let originalHomeEn = '';
  let originalHomeId = '';

  test('defaults render the approved values', async ({ request }) => {
    const home = await (await request.get('/')).text();
    originalHomeEn = titleOf(home);
    originalHomeId = titleOf(await (await request.get('/id')).text());
    expect(originalHomeEn).toBe('colonyhub | Integrated digital agency in Indonesia');
    expect(waNumbers(home)).toEqual(new Set([OLD_DIGITS]));
    expect(home).toContain('"sameAs":["https://instagram.com/colonyhub.id"]');
  });

  test('a role without the grant is refused (fail-closed)', async ({ request }) => {
    await login(request, 'editor');
    expect((await request.get(`${CC_URL}/api/site-settings`)).status()).toBe(403);
    const patch = await request.patch(`${CC_URL}/api/site-settings`, {
      data: { expectedRevision: 0, patch: {} },
      headers: ORIGIN,
    });
    expect(patch.status()).toBe(403);
  });

  test('draft is invisible; publish updates SSR HTML in both locales without a redeploy', async ({ request }) => {
    await login(request, 'admin');
    const { draft } = await snapshot(request);

    const save = await request.patch(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: {
        expectedRevision: draft.revision,
        patch: {
          seo: { en: { home: { title: NEW_TITLE } } },
          contact: { whatsapp: '+62 812-3456-7890' },
          social: { instagram: { enabled: false } },
          cta: { header: { destination: 'whatsapp' } },
        },
      },
    });
    expect(save.status()).toBe(200);

    // Draft only: nothing public changes.
    expect(titleOf(await (await request.get('/')).text())).toBe(originalHomeEn);

    // Changing where leads go needs explicit confirmation, enforced by the server.
    const saved = await snapshot(request);
    const unconfirmed = await request.post(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: { action: 'publish', expectedRevision: saved.draft.revision, operationId: 'e2e-publish-unconfirmed' },
    });
    expect(unconfirmed.status()).toBe(428);

    const publish = await request.post(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: {
        action: 'publish',
        expectedRevision: saved.draft.revision,
        operationId: 'e2e-publish-1',
        confirmLeadRouting: true,
      },
    });
    expect(publish.status()).toBe(200);
    const published = await publish.json();
    expect(published.version.syncStatus).toBe('synced');

    // Replaying the same operation returns the same version.
    const replay = await request.post(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: { action: 'publish', expectedRevision: saved.draft.revision, operationId: 'e2e-publish-1', confirmLeadRouting: true },
    });
    expect((await replay.json()).version.id).toBe(published.version.id);

    const home = await (await request.get('/')).text();
    expect(titleOf(home)).toBe('colonyhub | Agency for brands that grow &quot;together&quot; &lt;b&gt;');
    expect(home).toContain('<meta property="og:title" content="colonyhub | Agency for brands that grow &quot;together&quot; &lt;b&gt;"');
    expect(home).toContain('<meta name="twitter:title" content="colonyhub | Agency for brands that grow &quot;together&quot; &lt;b&gt;"');
    expect(home).not.toContain('<b>"');
    expect(waNumbers(home)).toEqual(new Set([NEW_DIGITS]));
    expect(home).toMatch(/header_consultation_cta"[^>]*href="https:\/\/wa\.me\/6281234567890\?text=/);
    expect(home).toContain('"telephone":"+6281234567890"');
    expect(home).not.toContain('"sameAs"');

    const homeId = await (await request.get('/id')).text();
    expect(titleOf(homeId)).toBe(originalHomeId);
    expect(waNumbers(homeId)).toEqual(new Set([NEW_DIGITS]));

    const contactId = await (await request.get('/id/contact?service=strategy')).text();
    expect(waNumbers(contactId)).toEqual(new Set([NEW_DIGITS]));
    expect(contactId).not.toContain('contact_instagram_cta');

    const llms = await (await request.get('/llms.txt')).text();
    expect(llms).toContain('- WhatsApp: +62 812-3456-7890');
    expect(llms).not.toContain('Instagram:');

    // Page-level SEO from settings never touches article metadata.
    const insights = await (await request.get('/insights')).text();
    expect(titleOf(insights)).toBe('Insights on Design, Engineering &amp; SEO | colonyhub');
  });

  test('mobile floating chat follows the published number', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/');
    const fab = page.locator('[data-cta-id="floating_whatsapp_fab"]');
    await expect(fab).toHaveAttribute('href', new RegExp(`^https://wa\\.me/${NEW_DIGITS}\\?text=`));
  });

  test('a stale revision conflicts; restoring defaults brings the original site back', async ({ request }) => {
    await login(request, 'admin');
    const stale = await request.patch(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: { expectedRevision: 0, patch: { contact: { email: 'stale@colonyhub.id' } } },
    });
    expect(stale.status()).toBe(409);
    expect((await stale.json()).conflict).toBe(true);

    const { draft } = await snapshot(request);
    const restore = await request.post(`${CC_URL}/api/site-settings`, {
      headers: ORIGIN,
      data: { action: 'restore', versionId: 'defaults', expectedRevision: draft.revision, operationId: 'e2e-restore-defaults' },
    });
    expect(restore.status()).toBe(200);
    expect((await restore.json()).version.syncStatus).toBe('synced');

    const home = await (await request.get('/')).text();
    expect(titleOf(home)).toBe(originalHomeEn);
    expect(waNumbers(home)).toEqual(new Set([OLD_DIGITS]));
    expect(home).toContain('"sameAs":["https://instagram.com/colonyhub.id"]');
    expect(home).toMatch(/header_consultation_cta"[^>]*href="\/contact"/);
  });

  test('production login never exposes dev quick-fill accounts (A07)', async ({ page, request }) => {
    const loginHtml = await (await request.get(`${CC_URL}/login`)).text();
    expect(loginHtml).not.toContain('colonyhub-admin-dev');
    expect(loginHtml).not.toContain('Dev fill:');

    await page.goto(`${CC_URL}/login`);
    await expect(page.getByText('Dev fill:')).toHaveCount(0);
  });

  test('Site Settings editor supports arrow-key tab navigation and screen-reader error linkage', async ({ page }) => {
    await page.goto(`${CC_URL}/login`);
    await page.getByLabel('Email', { exact: true }).fill('admin@colonyhub.local');
    await page.getByLabel('Password', { exact: true }).fill('colonyhub-admin-dev');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await page.waitForURL(`${CC_URL}/`);

    await page.goto(`${CC_URL}/site-settings`);
    const seoTab = page.getByRole('tab', { name: 'SEO' });
    const ctaTab = page.getByRole('tab', { name: 'CTA' });
    const contactTab = page.getByRole('tab', { name: 'Contact & social' });
    const historyTab = page.getByRole('tab', { name: 'History' });

    await expect(seoTab).toHaveAttribute('aria-selected', 'true');
    await expect(seoTab).toHaveAttribute('tabindex', '0');
    await expect(ctaTab).toHaveAttribute('tabindex', '-1');

    // ArrowRight -> CTA, ArrowRight -> Contact & social, End -> History, Home -> SEO, ArrowLeft -> wraps to History
    await seoTab.focus();
    await page.keyboard.press('ArrowRight');
    await expect(ctaTab).toBeFocused();
    await expect(ctaTab).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#ss-panel-cta')).toHaveAttribute('tabindex', '0');

    await page.keyboard.press('End');
    await expect(historyTab).toBeFocused();
    await expect(historyTab).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('Home');
    await expect(seoTab).toBeFocused();
    await expect(seoTab).toHaveAttribute('aria-selected', 'true');

    await page.keyboard.press('ArrowLeft');
    await expect(historyTab).toBeFocused();
    await expect(historyTab).toHaveAttribute('aria-selected', 'true');

    // Navigate to Contact & social via ArrowLeft and verify invalid field error aria-describedby + role="alert"
    await page.keyboard.press('ArrowLeft');
    await expect(contactTab).toBeFocused();
    await expect(contactTab).toHaveAttribute('aria-selected', 'true');

    const emailInput = page.locator('#ss-contact-email');
    await emailInput.fill('not-an-email');
    await emailInput.blur();
    await expect(emailInput).toHaveAttribute('aria-invalid', 'true');
    await expect(emailInput).toHaveAttribute('aria-describedby', /ss-contact-email-error/);
    await expect(page.locator('#ss-contact-email-error')).toHaveAttribute('role', 'alert');
  });
});
