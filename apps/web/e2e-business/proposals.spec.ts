import type { Locator, Page } from '@playwright/test';
import { shiftDate, todayJakarta, UNIT_SLUGS } from '@colonyhub/content/business';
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
import { WEB_URL } from './settings';

const PROPOSALS = '/api/business/proposals';
const LINK = new RegExp(`^${WEB_URL}/review/[\\w-]{43}$`);

const button = (place: Page | Locator, name: string) => place.getByRole('button', { name, exact: true });
const linkField = (dialog: Locator) => dialog.getByLabel('Link for the client');
const status = (page: Page) => page.locator('.cc-client-head .cc-badge');
const totals = (page: Page) => page.getByRole('region', { name: 'Total', exact: true });

async function addRow(page: Page, add: string, row: string): Promise<Locator> {
  await button(page, add).click();
  const group = page.getByRole('group', { name: row, exact: true });
  // Straight on to typing, without looking for the new row.
  await expect(group.locator('input').first()).toBeFocused();
  return group;
}

/** Sends the open draft and gives the address that the dialog shows. */
async function sendNow(page: Page): Promise<{ dialog: Locator; address: string }> {
  const dialog = await openPanel(page, button(page, 'Send…'), 'Send proposal');
  await button(dialog, 'Send and create link').click();
  await expect(linkField(dialog)).toHaveValue(LINK);
  return { dialog, address: await linkField(dialog).inputValue() };
}

/** Lets the pages of the app take their time, to act before they have loaded their data again. */
const slowPages = (page: Page, delay: number) =>
  page.route('**/proposals/*?_rsc=*', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, delay));
    await route.continue();
  });

/** Opens a proposal that was sent, and its editor after the warning. */
async function editSent(page: Page, id: string): Promise<void> {
  await open(page, `/proposals/${id}`);
  const warning = await openPanel(page, button(page, 'Edit proposal'), 'Edit a sent proposal');
  await button(warning, 'Continue editing').click();
  await expectPanelClosed(page);
}

/** Everything the browser keeps or shows outside the dialog, to look for a token in. */
const traces = (page: Page) =>
  page.evaluate(() =>
    JSON.stringify([
      location.href,
      history.state,
      { ...localStorage },
      { ...sessionStorage },
      performance.getEntriesByType('resource').map(({ name }) => name),
      document.documentElement.innerHTML,
    ]),
  );

test.describe('Making and sending', () => {
  test('a proposal is made, completed, sent, edited and sent again', async ({ page, data }) => {
    const lead = await data.addLead();
    const title = uniqueName('Website baru');
    await open(page, '/proposals');
    await page.getByRole('link', { name: '+ New proposal' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Create proposal');

    await button(page, 'Create draft').click();
    await expect(page.getByText('Choose the client first.')).toBeVisible();
    await expect(page.getByLabel('Client', { exact: true })).toBeFocused();
    await page.getByLabel('Client', { exact: true }).fill(lead.clientName);
    await button(page, lead.clientName).click();
    await expect(page.getByRole('button', { name: 'Change' })).toBeFocused();
    await page.getByLabel(/^Lead/).selectOption({ label: lead.title });
    await page.getByLabel('Proposal title').fill(title);
    await button(page, 'Create draft').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    await expect(page).toHaveTitle('Proposal | colonyhub');

    // Everything that is missing at once, each leading to its place.
    await button(page, 'Send…').click();
    const problems = page.getByRole('group', { name: /Cannot be sent yet/ });
    await expect(problems).toBeFocused();
    await expect(problems.getByRole('button')).toHaveText([/^Valid until/, /^Scope/, /^Prices/]);
    await problems.getByRole('button', { name: /^Prices/ }).click();
    await expect(page.getByRole('heading', { name: 'Prices', exact: true })).toBeFocused();
    await problems.getByRole('button', { name: /^Valid until/ }).click();
    await expect(page.getByLabel('Valid until')).toBeFocused();
    await page.getByLabel('Valid until').fill(shiftDate(todayJakarta(), { days: 14 }));

    await button(page, '+ Add heading').click();
    await page.getByLabel('Heading', { exact: true }).fill('Website');
    await page.getByLabel('Website, row 1').fill('Desain dan pembuatan halaman');
    const price = await addRow(page, '+ Add price', 'Price 1');
    await price.getByLabel('Description').fill('Desain dan pembuatan');
    await price.getByLabel('Amount (Rp)').fill('12500000');
    await expect(totals(page)).toContainText('Rp12.500.000');
    await price.getByLabel('Unit (optional)').focus();
    await price.getByLabel('Unit (optional)').selectOption('Creative');
    await expect(price.getByLabel('Amount (Rp)')).toHaveValue('12.500.000');
    const first = await addRow(page, '+ Add installment', 'Installment 1');
    await first.getByLabel('Name').fill('Uang muka');
    await expect(first.getByLabel('Amount (Rp)')).toHaveValue('12.500.000');
    await first.getByLabel('Amount (Rp)').fill('5.000.000');
    await expect(totals(page)).toContainText('Rp7.500.000');
    const second = await addRow(page, '+ Add installment', 'Installment 2');
    await second.getByLabel('Name').fill('Selesai');
    await expect(second.getByLabel('Amount (Rp)')).toHaveValue('7.500.000');
    await expect(totals(page)).toContainText('Rp0, adds up');
    await expect(page.getByText('Everything is complete.')).toBeVisible();

    // Saving leaves the focus where it is, and sending works before the page has loaded its data again.
    await slowPages(page, 1_500);
    await second.getByLabel('Name').press('Enter');
    await expect(noticeOf(page)).toContainText('Draft saved.');
    await expect(second.getByLabel('Name')).toBeFocused();

    const sent = await sendNow(page);
    await expect(linkField(sent.dialog)).toBeFocused();
    await expect(status(page)).toHaveText('Sent');
    const token = sent.address.split('/').at(-1)!;
    const whatsapp = (await sent.dialog.getByRole('link', { name: /^Copy and open WhatsApp/ }).getAttribute('href'))!;
    expect(whatsapp).toMatch(/^https:\/\/wa\.me\/628\d+\?text=Halo/);
    expect(whatsapp).not.toContain(token);
    // Closing it before the link was copied asks first, because it is not shown again.
    await button(sent.dialog, 'Close').click();
    const question = sent.dialog.getByRole('alertdialog', { name: 'Link not copied yet' });
    await question.getByRole('button', { name: 'Back to the link' }).click();
    await expect(linkField(sent.dialog)).toHaveValue(sent.address);
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await button(sent.dialog, 'Copy link').click();
    await expect(sent.dialog.getByText('Link copied.')).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(sent.address);
    await button(sent.dialog, 'Close').click();
    await expectPanelClosed(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
    expect(await traces(page)).not.toContain(token);
    await page.reload({ waitUntil: 'networkidle' });
    expect(await traces(page)).not.toContain(token);
    const [stored] = await data.proposalsNamed(title);
    expect(stored).toMatchObject({ status: 'terkirim', currentVersion: 1, leadId: lead.id, onceTotal: 12_500_000 });
    expect((await data.lead(lead.id))!.stage).toBe('proposal');

    // Editing what the client has: a warning first, and nothing happens to the link before the save.
    const warning = await openPanel(page, button(page, 'Edit proposal'), 'Edit a sent proposal');
    await expect(warning).toContainText('that link stops working');
    await expect(warning).toContainText('send the new version');
    await button(warning, 'Continue editing').click();
    await expectPanelClosed(page);
    await expect(page.getByText('This proposal has been sent.')).toBeVisible();
    await expect(page.getByLabel('Proposal title')).toBeFocused();
    await page.getByLabel('Proposal title').fill(`${title} revisi`);
    expect((await data.proposal(stored!.id))!.links[0]!.state).toBe('aktif');
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
    await expect(status(page)).toHaveText('Draft');
    await expect(page.getByText('This proposal has been sent.')).toHaveCount(0);
    expect((await data.proposal(stored!.id))!.links[0]).toMatchObject({ state: 'dicabut', revokeReason: 'diganti' });

    const again = await sendNow(page);
    expect(again.address).not.toBe(sent.address);
    const { proposal, versions } = (await data.proposal(stored!.id))!;
    expect(proposal).toMatchObject({ status: 'terkirim', currentVersion: 2, title: `${title} revisi` });
    expect(versions).toHaveLength(2);
  });

  test('WhatsApp opens only with the link copied', async ({ page, context, data }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await context.route('https://wa.me/**', (route) => route.fulfill({ body: 'WhatsApp' }));
    let opened = 0;
    page.on('popup', () => (opened += 1));
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const { dialog, address } = await sendNow(page);
    await expect(linkField(dialog)).toHaveAttribute('autocomplete', 'off');
    const whatsapp = dialog.getByRole('link', { name: /^Copy and open WhatsApp/ });

    await page.evaluate(() => {
      document.execCommand = () => false;
    });
    await whatsapp.click();
    await expect(dialog.getByRole('status')).toContainText('copy it yourself');
    await expect(linkField(dialog)).toBeFocused();
    expect(await page.evaluate(() => getSelection()!.toString())).toBe(address);
    expect(opened).toBe(0);
    // Copied by hand, so there is nothing left to wait for.
    await page.keyboard.press('ControlOrMeta+c');
    await Promise.all([page.waitForEvent('popup'), whatsapp.click()]);

    await page.evaluate(() => {
      delete (document as Partial<Document>).execCommand;
      return navigator.clipboard.writeText('yang lain');
    });
    await page.bringToFront();
    const [popup] = await Promise.all([page.waitForEvent('popup'), whatsapp.click()]);
    expect(popup.url()).toMatch(/^https:\/\/wa\.me\//);
    await page.bringToFront();
    await expect(dialog.getByRole('status')).toHaveText('Link copied. Paste it into the WhatsApp message.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
    await button(dialog, 'Close').click();
    await expectPanelClosed(page);
  });

  test('without a connection the dialog stays, and gets its link afterwards', async ({ page, context, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const dialog = await openPanel(page, button(page, 'Send…'), 'Send proposal');
    await context.setOffline(true);
    await button(dialog, 'Send and create link').click();
    await expect(dialog.getByRole('alert')).toContainText('The answer of the server did not arrive.');
    // Long enough for a page that would load itself again.
    await page.waitForTimeout(1_000);
    await context.setOffline(false);
    await button(dialog, 'Create new link').click();
    await expect(linkField(dialog)).toHaveValue(LINK);
    expect((await data.proposal(id))!.proposal).toMatchObject({ status: 'terkirim', currentVersion: 1 });
  });

  test('closing after a lost answer shows how things are now', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    await loseNextAnswer(page, `**${PROPOSALS}/${id}/send`);
    const dialog = await openPanel(page, button(page, 'Send…'), 'Send proposal');
    await button(dialog, 'Send and create link').click();
    await expect(dialog.getByRole('alert')).toContainText('may have been sent already');
    await dialog.locator('.cc-form-actions').getByRole('button', { name: 'Close' }).click();
    await expectPanelClosed(page);
    await expect(status(page)).toHaveText('Sent');
  });

  test('a draft that someone else changed is read again before it is sent', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const dialog = await openPanel(page, button(page, 'Send…'), 'Send proposal');
    await data.changeProposal(id, { summary: 'Summary rekan' });
    await button(dialog, 'Send and create link').click();
    await expect(dialog).toContainText('Close this, check the content, then send again.');
    await expect(button(dialog, 'Send and create link')).toHaveCount(0);
    await expect(dialog.locator('.cc-form-actions').getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expectPanelClosed(page);
    await expect(page.getByLabel(/^Summary for the client/)).toHaveValue('Summary rekan');
    await sendNow(page);
  });

  test('a slow page does not make the same proposal twice', async ({ page, data }) => {
    const { clientId, clientName } = await data.addLead();
    const title = uniqueName('Sekali saja');
    await open(page, `/proposals/new?klien=${clientId}`);
    await expect(page.getByText(clientName)).toBeVisible();
    await slowPages(page, 2_000);
    await page.getByLabel('Proposal title').fill(title);
    await button(page, 'Create draft').click();
    const opening = button(page, 'Opening proposal…');
    await expect(opening).toHaveAttribute('aria-disabled', 'true');
    await opening.click({ force: true });
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
    expect(await data.proposalsNamed(title)).toHaveLength(1);
  });

  test('the lead it was started from goes with its client', async ({ page, data }) => {
    const lead = await data.addLead();
    const other = await data.addLead();
    await open(page, `/proposals/new?klien=${lead.clientId}&prospek=${lead.id}`);
    const choice = page.getByLabel(/^Lead/);
    await expect(choice.locator('option', { hasText: lead.title })).toHaveCount(1);
    await page.getByRole('button', { name: 'Change' }).click();
    await page.route(`**/api/business/clients/${other.clientId}`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_500));
      await route.continue();
    });
    await page.getByLabel('Client', { exact: true }).fill(other.clientName);
    await button(page, other.clientName).click();
    await expect(choice).toBeVisible();
    expect(await choice.locator('option').allTextContents()).not.toContain(lead.title);
    await expect(choice.locator('option', { hasText: other.title })).toHaveCount(1);
  });

  test('after a lost answer the proposal is sent once and gets a link that works', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    await loseNextAnswer(page, `**${PROPOSALS}/${id}/send`);
    const dialog = await openPanel(page, button(page, 'Send…'), 'Send proposal');
    await button(dialog, 'Send and create link').click();
    await expect(dialog.getByRole('alert')).toContainText('may have been sent already');
    await expect(linkField(dialog)).toHaveCount(0);
    await button(dialog, 'Create new link').click();
    await expect(linkField(dialog)).toHaveValue(LINK);
    const { proposal, versions, links } = (await data.proposal(id))!;
    expect(proposal).toMatchObject({ status: 'terkirim', currentVersion: 1 });
    expect(versions).toHaveLength(1);
    expect(links).toMatchObject([{ state: 'aktif' }]);
    const token = (await linkField(dialog).inputValue()).split('/').at(-1)!;
    await data.answer(token, 'setuju');
    expect((await data.proposal(id))!.proposal.status).toBe('disetujui');
  });

  test('a new link replaces the old one, also after its answer got lost', async ({ page, data }) => {
    const proposal = await data.addProposal();
    const old = await data.sendProposal(proposal);
    await open(page, `/proposals/${proposal.id}`);
    await loseNextAnswer(page, `**/api/business/review-links/${old.linkId}/reissue`);
    const dialog = await openPanel(page, button(page, 'Create new link'), 'Create new link');
    await expect(dialog).toContainText('The old link stops working.');
    await button(dialog, 'Create new link').click();
    await expect(dialog.getByRole('alert')).toContainText('the old link may no longer work');
    await button(dialog, 'Create new link').click();
    await expect(linkField(dialog)).toHaveValue(LINK);
    const token = (await linkField(dialog).inputValue()).split('/').at(-1)!;
    await expect(data.answer(old.rawToken, 'setuju')).rejects.toThrow('not_found');
    await data.answer(token, 'setuju');
  });
});

test.describe('The editor', () => {
  test('free headings without a unit are added, ordered, deleted and saved', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const headingAt = (name: string) => page.getByRole('group', { name: `Scope ${name}`, exact: true });
    const [first, added] = [headingAt('Desain'), headingAt('Pendampingan acara')];

    await button(page, '+ Add heading').click();
    const empty = headingAt('Heading 2');
    await expect(empty.getByLabel('Heading', { exact: true })).toBeFocused();
    await empty.getByLabel('Heading', { exact: true }).fill('Pendampingan acara');
    await expect(added.getByLabel('Unit (optional)')).toHaveValue('');
    await added.getByLabel('Pendampingan acara, row 1').fill('Rapat mingguan');
    await button(added, '+ Add row to Pendampingan acara').click();
    await expect(added.getByLabel('Pendampingan acara, row 2')).toBeFocused();
    await added.getByLabel('Pendampingan acara, row 2').fill('Dokumentasi');

    await button(added, 'Move Pendampingan acara, row 2 up').press('Enter');
    await expect(added.getByLabel('Pendampingan acara, row 1')).toHaveValue('Dokumentasi');
    await button(added, 'Move Pendampingan acara up').click();
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
    const { headings, scope, units } = (await data.proposal(id))!.proposal.draftJson;
    expect(headings.map(({ title, unit }) => [title, unit])).toEqual([['Pendampingan acara', null], ['Desain', 'creative']]);
    expect(scope.map(({ text }) => text)).toEqual(['Desain halaman utama', 'Dokumentasi', 'Rapat mingguan']);
    expect(units).toEqual(['creative']);

    // What was written under it goes too, so it asks first.
    await button(first, 'Delete heading Desain').click();
    const question = page.getByRole('dialog', { name: 'Delete heading' });
    await button(question, 'Cancel').click();
    await expect(first).toBeVisible();
    await button(first, 'Delete heading Desain').click();
    await button(question, 'Delete heading').click();
    await expect(first).toHaveCount(0);
    await expect(added).toBeVisible();
  });

  test('the texts of a unit are added below what was typed, once and in the language of the proposal', async ({ page, data }) => {
    const { id } = await data.addProposal({ draft: { locale: 'en' } });
    await open(page, `/proposals/${id}`);
    const social = page.getByRole('group', { name: 'Scope Social Unit', exact: true });
    const fill = async () => {
      const dialog = await openPanel(page, button(page, 'Fill from colonyhub units'), 'Fill from colonyhub units');
      await expect(dialog).toContainText('in English');
      await dialog.getByRole('checkbox', { name: 'Social' }).check();
      await button(dialog, 'Add to scope').click();
      await expectPanelClosed(page);
    };
    await fill();
    await expect(noticeOf(page)).toContainText('added to the scope.');
    await expect(social.getByLabel('Unit (optional)')).toHaveValue('social');
    await expect(page.getByLabel('Desain, row 1')).toHaveValue('Desain halaman utama');
    await fill();
    await expect(noticeOf(page)).toContainText('These rows are in the scope already.');
    await expect(social).toHaveCount(1);

    // The language changes the fixed texts only.
    const row = social.getByLabel('Social Unit, row 1');
    const text = await row.inputValue();
    await page.getByRole('radio', { name: 'Indonesian' }).check();
    await expect(row).toHaveValue(text);
  });

  test('a change by someone else keeps the typed text', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const price = page.getByRole('group', { name: 'Price 1', exact: true });
    await price.getByLabel('Description').fill('Uraian saya');
    await data.changeProposal(id, { summary: 'Summary rekan' });
    await button(page, 'Save draft').click();
    await expect(page.locator('main').getByRole('alert')).toContainText('Someone else has just changed this record');
    await expect(price.getByLabel('Description')).toHaveValue('Uraian saya');
    await expect(page.getByLabel(/^Summary for the client/)).toHaveValue('Summary rekan');
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
    const { draftJson } = (await data.proposal(id))!.proposal;
    expect(draftJson).toMatchObject({ summary: 'Summary rekan', lines: [{ description: 'Uraian saya' }] });
  });

  test('a proposal that a colleague sent meanwhile keeps its link until I agree', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    await page.getByLabel(/^Summary for the client/).fill('Ringkasan saya');
    await data.sendProposal((await data.proposal(id))!.proposal);
    await slowPages(page, 4_000);
    await button(page, 'Save draft').click();
    await expect(page.locator('main').getByRole('alert')).toContainText('Someone else has just changed this record');
    await button(page, 'Save draft').click();
    const warning = page.getByRole('dialog', { name: 'Edit a sent proposal' });
    await expect(warning).toBeVisible();
    expect((await data.proposal(id))!.links).toMatchObject([{ state: 'aktif' }]);
    await warning.locator('.cc-form-actions').getByRole('button').first().click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
    await expect(status(page)).toHaveText('Draft');
    await expect(page.getByLabel(/^Summary for the client/)).toHaveValue('Ringkasan saya');
    expect((await data.proposal(id))!.proposal.draftJson.summary).toBe('Ringkasan saya');
  });

  test('the client approves while the editor is open: nothing can be saved, the text stays', async ({ page, data }) => {
    const proposal = await data.addProposal();
    const { rawToken } = await data.sendProposal(proposal);
    await editSent(page, proposal.id);
    const summary = page.getByLabel(/^Summary for the client/);
    await summary.fill('Ringkasan saya');
    await data.answer(rawToken, 'setuju');
    await button(page, 'Save draft').click();
    const main = page.locator('main');
    await expect(main.getByRole('alert')).toHaveText(
      'The client has approved this proposal, so it can no longer be changed. Copy what you typed if you still need it, then create a new proposal.',
    );
    await expect(status(page)).toHaveText('Approved');
    await expect(main.getByText(/stops working|a draft again|someone else/i)).toHaveCount(0);
    await expect(main.getByRole('button', { name: /^(Save draft|Send…)$/ })).toHaveCount(0);
    await expect(summary).toHaveValue('Ringkasan saya');
    await button(page, 'Cancel').click();
    await button(page.getByRole('dialog', { name: 'Discard changes' }), 'Discard changes').click();
    await expectPanelClosed(page);
    await expect(summary).toHaveCount(0);
    const stored = (await data.proposal(proposal.id))!.proposal;
    expect(stored.status).toBe('disetujui');
    expect(stored.draftJson.summary).not.toBe('Ringkasan saya');
  });

  for (const [decision, told] of [
    ['revisi', 'The client has just asked for changes and your input is not saved yet.'],
    ['tolak', 'The client has just declined this proposal and your input is not saved yet.'],
  ] as const) {
    test(`the client answers "${decision}" while the editor is open: saving again makes a draft`, async ({ page, data }) => {
      const proposal = await data.addProposal();
      const { rawToken } = await data.sendProposal(proposal);
      await editSent(page, proposal.id);
      const summary = page.getByLabel(/^Summary for the client/);
      await summary.fill('Ringkasan saya');
      await data.answer(rawToken, decision, 'Notes contoh');
      await button(page, 'Save draft').click();
      const notice = page.locator('main').getByRole('alert');
      await expect(notice).toContainText(told);
      await expect(notice).toContainText('Your input is still in the form.');
      await expect(page.locator('main')).not.toContainText('Someone else');
      await expect(page.locator('main')).toContainText('Notes contoh');
      await button(page, 'Save draft').click();
      await expect(noticeOf(page)).toContainText('Draft saved.');
      await expect(status(page)).toHaveText('Draft');
      await expect(summary).toHaveValue('Ringkasan saya');
      expect((await data.proposal(proposal.id))!.proposal).toMatchObject({
        status: 'draft',
        draftJson: { summary: 'Ringkasan saya' },
      });
    });
  }

  test('a session that ended does not cost the typed text', async ({ page, context, data }) => {
    const proposal = await data.addProposal();
    await data.sendProposal(proposal);
    const draft = await data.addProposal();
    const cookies = await context.cookies();
    const summary = page.getByLabel(/^Summary for the client/);
    const tryIn = async (opener: string, title: string, submit: string, close: string) => {
      const dialog = await openPanel(page, button(page, opener), title);
      await context.clearCookies();
      await button(dialog, submit).click();
      await expect(dialog.getByRole('alert')).toContainText('Sign in again in a new tab');
      await page.waitForTimeout(1_000);
      await button(dialog.locator('.cc-form-actions'), close).click();
      await expectPanelClosed(page);
      await expect(summary).toHaveValue('Ringkasan saya');
      await context.addCookies(cookies);
    };

    await open(page, `/proposals/${draft.id}`);
    await summary.fill('Ringkasan saya');
    await tryIn('Cancel proposal', 'Cancel proposal', 'Cancel proposal', 'Back');
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');

    await editSent(page, proposal.id);
    await summary.fill('Ringkasan saya');
    await tryIn('Create new link', 'Create new link', 'Create new link', 'Cancel');
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
  });

  test('a save without a connection leads to its message, not to what is missing for sending', async ({
    page,
    context,
    data,
  }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const description = page.getByRole('group', { name: 'Price 1', exact: true }).getByLabel('Description');
    await description.fill('');
    await button(page, 'Send…').click();
    await expect(description).toHaveAttribute('aria-invalid', 'true');
    await context.setOffline(true);
    await button(page, 'Save draft').click();
    await expect(page.locator('.cc-form-messages')).toBeFocused();
    await expect(page.locator('.cc-form-messages').getByRole('alert')).toBeVisible();
    await context.setOffline(false);
    await button(page, 'Save draft').click();
    await expect(noticeOf(page)).toContainText('Draft saved.');
  });

  test('signing out with unsaved changes asks first', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const title = page.getByLabel('Proposal title');
    await title.fill('Belum disimpan');
    // The session is shared by all tests, so it has to live on.
    let isOut = false;
    await page.route('**/api/auth/logout', async (route) => {
      isOut = true;
      await page.context().clearCookies();
      await route.fulfill({ json: { ok: true } });
    });
    const dialog = page.getByRole('dialog', { name: 'Changes not saved' });
    await button(page, 'Sign out').click();
    await button(dialog, 'Stay here').click();
    await expectPanelClosed(page);
    await expect(title).toHaveValue('Belum disimpan');
    expect(isOut).toBe(false);
    await button(page, 'Sign out').click();
    await button(dialog, 'Discard changes').click();
    await expect(page).toHaveURL(/\/login$/);
    expect(isOut).toBe(true);
  });

  test('leaving with unsaved changes asks first', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, '/proposals');
    await page.locator(`a[href="/proposals/${id}"]`).click();
    const title = page.getByLabel('Proposal title');
    await title.fill('Belum disimpan');
    const stay = async () => {
      const dialog = page.getByRole('dialog', { name: 'Changes not saved' });
      await expect(button(dialog, 'Stay here')).toBeFocused();
      await page.keyboard.press('Enter');
      await expectPanelClosed(page);
      await expect(title).toHaveValue('Belum disimpan');
    };
    const away = page.getByRole('link', { name: 'All proposals' });
    await away.click();
    await stay();
    await page.evaluate(() => history.back());
    await stay();
    expect(page.url()).toContain(id);

    await away.click();
    await button(page.getByRole('dialog', { name: 'Changes not saved' }), 'Discard changes').click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Proposals');
    expect((await data.proposal(id))!.proposal.title).not.toBe('Belum disimpan');
  });

  test('375px and keyboard only: a large draft is changed and saved', async ({ page, data }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const rows = Array.from({ length: 60 }, (_, index) => index);
    const headings = UNIT_SLUGS.map((unit) => ({ id: crypto.randomUUID(), title: `Bagian ${unit}`, unit }));
    const { id } = await data.addProposal({
      draft: {
        headings,
        scope: rows.map((row) => ({ id: crypto.randomUUID(), headingId: headings[row % 6]!.id, text: `Scope ${row}` })),
      },
    });
    await open(page, `/proposals/${id}`);
    await expectNoSidewaysScroll(page);
    const amount = page.getByRole('group', { name: 'Price 1', exact: true }).getByLabel('Amount (Rp)');
    await amount.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('1,5 juta');
    await expect(totals(page)).toContainText('1 amount cannot be read');
    await page.keyboard.press('Enter');
    await expect(amount).toHaveAttribute('aria-invalid', 'true');
    await expect(amount).toBeFocused();
    await expect(amount).toHaveValue('1,5 juta');
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.type('1500000');
    await page.keyboard.press('Enter');
    await expect(noticeOf(page)).toContainText('Draft saved.');
    // The field with the focus is neither under the bar with the buttons nor under the top bar.
    const [field, bar] = [await amount.boundingBox(), await page.locator('.cc-form-actions').boundingBox()];
    expect(field!.y).toBeGreaterThan(56);
    expect(field!.y + field!.height).toBeLessThanOrEqual(bar!.y);
    expect((await data.proposal(id))!.proposal.draftJson.lines[0]!.amount).toBe(1_500_000);
  });

  test('a draft is cancelled after a confirmation', async ({ page, data }) => {
    const { id } = await data.addProposal();
    await open(page, `/proposals/${id}`);
    const dialog = await openPanel(page, button(page, 'Cancel proposal'), 'Cancel proposal');
    await button(dialog, 'Cancel proposal').click();
    await expect(noticeOf(page)).toContainText('Proposal cancelled.');
    await expect(status(page)).toHaveText('Cancelled');
    await expect(page.getByRole('button', { name: /Save|Send|Edit|Cancel/ })).toHaveCount(0);
    expect((await data.proposal(id))!.proposal.status).toBe('dibatalkan');
  });
});

test.describe('The answer of the client', () => {
  test('is shown as text, and its link can be closed without losing it', async ({ page, data }) => {
    const proposal = await data.addProposal();
    const { rawToken } = await data.sendProposal(proposal);
    const note = '<img src=x onerror=alert(1)> Tolong tiga termin';
    await data.answer(rawToken, 'revisi', note, '<b>Budi</b> Contoh');
    await open(page, `/proposals/${proposal.id}`);
    const answer = page.getByRole('region', { name: 'Link and client answer' });
    await expect(answer).toContainText('Changes requested by <b>Budi</b> Contoh');
    await expect(answer).toContainText(note);
    await expect(answer).toContainText(/\d{4} at \d\d:\d\d WIB/);
    await expect(page.locator('img[src="x"]')).toHaveCount(0);
    await expect(button(answer, 'Create new link')).toHaveCount(0);

    const dialog = await openPanel(page, button(answer, 'Close link'), 'Close link');
    await expect(dialog).toContainText('The client can no longer open this document');
    await expect(dialog).toContainText('The answer of the client is kept');
    await button(dialog, 'Close link').click();
    await expect(noticeOf(page)).toContainText('The answer of the client is kept.');
    await expect(answer).toContainText('Link closed');
    await expect(answer).toContainText(note);
    const { links, proposal: stored } = (await data.proposal(proposal.id))!;
    expect(stored.status).toBe('revisi');
    expect(links).toMatchObject([{ state: 'dicabut', decisions: [{ decision: 'revisi', note }] }]);
  });

  test('an open link is withdrawn and can be made again', async ({ page, data }) => {
    const proposal = await data.addProposal();
    const { rawToken } = await data.sendProposal(proposal);
    await open(page, `/proposals/${proposal.id}`);
    const answer = page.getByRole('region', { name: 'Link and client answer' });
    await expect(answer).toContainText('Not opened yet');
    const dialog = await openPanel(page, button(answer, 'Revoke link'), 'Revoke link');
    await button(dialog, 'Revoke link').click();
    await expect(answer).toContainText('Link closed');
    await expect(data.answer(rawToken, 'setuju')).rejects.toThrow('closed');
    await expect(button(answer, 'Create new link')).toBeVisible();
  });
});

test.describe('Permissions', () => {
  const CHANGE_BUTTONS = /Buat|Edit|Send|Save|Cancel|Cabut|Close link|Add|Delete/;

  async function addRecords(data: Data) {
    const { clientId, clientName } = await data.addLead({ contact: uniqueWhatsapp() });
    const draft = await data.addProposal({ clientId });
    const sent = await data.addProposal({ clientId });
    const { linkId } = await data.sendProposal(sent);
    return { clientId, clientName, draft, sent, linkId };
  }
  type Records = Awaited<ReturnType<typeof addRecords>>;

  test.describe('view only', () => {
    test.use({ role: 'proposalsView' });
    test('reads everything and changes nothing', async ({ page, data }) => {
      const { clientName, draft, sent } = await addRecords(data);
      for (const path of ['/proposals', `/proposals/${draft.id}`, `/proposals/${sent.id}`]) {
        await open(page, path);
        await expect(page.locator('main')).toContainText(clientName);
        await expect(page.locator('main')).toContainText('Rp10.000.000');
        await expect(page.locator('main').getByRole('button', { name: CHANGE_BUTTONS })).toHaveCount(0);
        await expect(page.locator('main').getByRole('link', { name: /Create proposal/ })).toHaveCount(0);
        await expect(page.locator('main a[href^="/clients"]')).toHaveCount(0);
      }
      await open(page, '/proposals/new');
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Access denied');
    });
  });

  test.describe('create, without clients', () => {
    test.use({ role: 'proposalsCreate' });
    test('picks a client by name and never sees a contact', async ({ page, api, data }) => {
      const { clientName } = await addRecords(data);
      await open(page, '/proposals/new');
      await page.getByLabel('Client', { exact: true }).fill(clientName);
      await button(page, clientName).click();
      await expect(page.getByLabel(/^Lead/)).toHaveCount(0);
      const title = uniqueName('Tanpa akses klien');
      await page.getByLabel('Proposal title').fill(title);
      await button(page, 'Create draft').click();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
      await expect(button(page, 'Save draft')).toBeVisible();
      await expect(button(page, 'Send…')).toHaveCount(0);
      await expect(button(page, 'Cancel proposal')).toHaveCount(0);
      expect(await page.content()).not.toMatch(/628\d{8}/);
      expect((await api.get(`${PROPOSALS}/clients`)).status).toBe(200);
      expect((await api.get('/api/business/clients')).status).toBe(403);
    });
  });

  test.describe('send, without clients', () => {
    test.use({ role: 'proposalsSend' });
    test('sends what others wrote, and opens WhatsApp without a number', async ({ page, data }) => {
      const { draft } = await addRecords(data);
      await open(page, `/proposals/${draft.id}`);
      await expect(button(page, 'Save draft')).toHaveCount(0);
      const { dialog } = await sendNow(page);
      const whatsapp = dialog.getByRole('link', { name: /^Copy and open WhatsApp/ });
      await expect(whatsapp).toHaveAttribute('href', /^https:\/\/wa\.me\/\?text=/);
      await expect(status(page)).toHaveText('Sent');
    });
  });

  test('the client page has a section for people who may see proposals', async ({ page, data, as }) => {
    const { clientId, draft } = await addRecords(data);
    await open(page, `/clients/${clientId}`);
    const section = page.getByRole('region', { name: 'Proposals', exact: true });
    await expect(section.getByRole('link', { name: draft.title })).toBeVisible();
    await expect(section.getByRole('link', { name: '+ New proposal' })).toHaveAttribute('href', `/proposals/new?klien=${clientId}`);
    expect((await as('clientsView').get(PROPOSALS)).status).toBe(403);
  });

  test('the server refuses what the screen hides', async ({ data, as }) => {
    const { draft, sent, linkId, clientId } = await addRecords(data);
    const change = (records: Pick<Records['draft'], 'id' | 'revision'>) => ({
      operationId: crypto.randomUUID(),
      expectedRevision: records.revision,
    });
    const operation = () => ({ operationId: crypto.randomUUID() });
    const attempts = (api: Api) => ({
      create: () =>
        api.create(PROPOSALS, { clientId, leadId: null, validUntil: null, draft: data.proposalDraft() }),
      edit: () =>
        api.change(`${PROPOSALS}/${draft.id}`, draft.revision, {
          clientId,
          leadId: null,
          validUntil: null,
          draft: data.proposalDraft(),
        }),
      send: () => api.send('POST', `${PROPOSALS}/${draft.id}/send`, { body: change(draft) }),
      cancel: () => api.send('POST', `${PROPOSALS}/${draft.id}/cancel`, { body: change(draft) }),
      revoke: () => api.send('POST', `/api/business/review-links/${linkId}/revoke`, { body: operation() }),
      reissue: () => api.send('POST', `/api/business/review-links/${linkId}/reissue`, { body: operation() }),
    });
    const refused = {
      proposalsView: ['create', 'edit', 'send', 'cancel', 'revoke', 'reissue'],
      proposalsCreate: ['send', 'cancel', 'revoke', 'reissue'],
      proposalsSend: ['create', 'edit', 'cancel'],
      proposalsDelete: ['create', 'edit', 'send', 'revoke', 'reissue'],
    } as const;
    for (const [role, names] of Object.entries(refused) as [keyof typeof refused, readonly (keyof ReturnType<typeof attempts>)[]][]) {
      for (const name of names) expect((await attempts(as(role))[name]()).status, `${role} ${name}`).toBe(403);
    }
    expect((await data.proposal(draft.id))!.proposal).toMatchObject({ status: 'draft', revision: draft.revision });
    expect((await data.proposal(sent.id))!.links).toMatchObject([{ state: 'aktif' }]);
  });
});
