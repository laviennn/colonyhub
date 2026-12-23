import { expect, expectNoSidewaysScroll, expectPanelClosed, noticeOf, open, openPanel, test, uniqueName } from './fixtures';
import { WEB_URL } from './settings';

/** From the approval of a proposal to the first answer about a result. */
test('a proposal becomes a project, and the client asks for a revision of a result', async ({ page, browser, data }) => {
  const title = uniqueName('Website');
  const proposal = await data.addProposal({ draft: { title } });
  const { rawToken } = await data.sendProposal(proposal);

  const visit = await browser.newContext({
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { 'x-forwarded-for': '198.51.100.201' },
  });
  const client = await visit.newPage();
  const answer = async (choice: string, note: string, send: string) => {
    const form = client.locator('#answer');
    await form.getByRole('radio', { name: choice }).check();
    await form.getByRole('textbox').first().fill('Budi Contoh');
    if (note) await form.getByRole('textbox').nth(1).fill(note);
    await form.locator('button[type="submit"]').click();
    await expect(form.locator('#confirm-heading')).toBeFocused();
    await form.getByRole('button', { name: send, exact: true }).click();
  };
  await open(client, `${WEB_URL}/review/${rawToken}`);
  await answer('Setujui', '', 'Setujui proposal ini');
  await expect.poll(async () => (await data.projectsNamed(title)).length).toBe(1);

  // The stage moves with the keyboard alone, and the focus goes along with the card.
  await open(page, '/projects');
  const column = (name: string) => page.getByRole('region', { name: new RegExp(`^${name} \\(`) });
  await expect(column('Discover').getByRole('link', { name: title })).toBeVisible();
  await page.getByRole('button', { name: `Pindahkan ${title}, sekarang di Discover` }).focus();
  await page.keyboard.press('Enter');
  const move = page.getByRole('dialog', { name: `Pindahkan ${title}` });
  await expect(move.getByRole('button', { name: 'Define', exact: true })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(column('Define').getByRole('link', { name: title })).toBeVisible();
  await expect(noticeOf(page)).toContainText(`${title} dipindahkan ke Define.`);
  await expect(page.getByRole('button', { name: `Pindahkan ${title}, sekarang di Define` })).toBeFocused();
  const [project] = await data.projectsNamed(title);
  expect(project).toMatchObject({ stage: 'define' });

  // A result needs its link before the client can be asked.
  await column('Define').getByRole('link', { name: title }).click();
  await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Minta persetujuan/ })).toHaveCount(0);
  const edit = await openPanel(page, page.getByRole('button', { name: 'Ubah Desain halaman utama' }), 'Ubah deliverable');
  await edit.getByLabel('Status').selectOption('dikerjakan');
  await edit.getByLabel(/^Tautan hasil/).fill('https://contoh.test/hasil');
  await edit.getByRole('button', { name: 'Simpan deliverable' }).click();
  await expectPanelClosed(page);
  const ask = await openPanel(
    page,
    page.getByRole('button', { name: 'Minta persetujuan Desain halaman utama' }),
    'Minta persetujuan klien',
  );
  await ask.getByRole('button', { name: 'Buat tautan', exact: true }).click();
  const link = await ask.getByLabel('Tautan untuk klien').inputValue();
  expect(link).toMatch(/\/review\/[\w-]{43}$/);

  await open(client, `${WEB_URL}/review/${link.split('/').at(-1)}`);
  await expect(client.getByRole('heading', { level: 1, name: 'Desain halaman utama' })).toBeVisible();
  await expect(client.getByRole('link', { name: /Buka hasilnya/ })).toHaveAttribute('href', 'https://contoh.test/hasil');
  await expect(client.locator('#answer').getByRole('radio')).toHaveCount(2);
  await answer('Minta revisi', 'Warnanya lebih gelap', 'Kirim permintaan revisi');
  await expect
    .poll(async () => (await data.project(project!.id))!.deliverables.items[0])
    .toMatchObject({ status: 'dikerjakan', clientNote: 'Warnanya lebih gelap' });
  await visit.close();

  await open(page, `/projects/${project!.id}`);
  await expect(page.locator('main')).toContainText('Warnanya lebih gelap');
  await expect(page.locator('main')).toContainText('Minta revisi oleh Budi Contoh');
});

test('a refused move goes back, with the reason', async ({ page, data, as }) => {
  const project = await data.addProject();
  await open(page, '/projects');
  expect((await as('superadmin').change(`/api/business/projects/${project.id}`, 1, { notes: 'Lain' })).status).toBe(200);
  const move = await openPanel(
    page,
    page.getByRole('button', { name: `Pindahkan ${project.name}, sekarang di Discover` }),
    `Pindahkan ${project.name}`,
  );
  await move.getByRole('button', { name: 'Create', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: `${project.name} kembali ke tahap semula.` })).toBeVisible();
  await expect(page.getByRole('button', { name: `Pindahkan ${project.name}, sekarang di Discover` })).toBeVisible();
  expect((await data.project(project.id))!.project.stage).toBe('discover');
});

test('finishing with open work asks once more, and the project can be opened again', async ({ page, data }) => {
  const project = await data.addProject();
  await data.addDeliverable(project.id);
  await open(page, `/projects/${project.id}`);
  const close = await openPanel(page, page.getByRole('button', { name: 'Selesaikan', exact: true }), 'Selesaikan proyek');
  await close.getByRole('button', { name: 'Selesaikan proyek', exact: true }).click();
  await expect(close.getByRole('alert')).toContainText('1 deliverable dan 0 milestone');
  await close.getByRole('button', { name: 'Tetap selesaikan proyek' }).click();
  await expectPanelClosed(page);
  await expect(page.getByRole('button', { name: /^Ubah / })).toHaveCount(0);

  await open(page, '/projects');
  await page.getByRole('button', { name: 'Selesai', exact: true }).click();
  await expect(page.getByRole('link', { name: project.name })).toBeVisible();
  await open(page, `/projects/${project.id}`);
  const again = await openPanel(page, page.getByRole('button', { name: 'Buka lagi', exact: true }), 'Buka lagi proyek');
  await again.getByRole('button', { name: 'Buka lagi', exact: true }).click();
  await expectPanelClosed(page);
  expect((await data.project(project.id))!.project.status).toBe('berjalan');
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test('the stages are tabs with counts, and nothing runs off the side', async ({ page, data }) => {
    const member = await data.addMember({ maxActive: 1 });
    const project = await data.addProject({ model: 'grow' });
    await data.addDeliverable(project.id, { status: 'dikerjakan', assigneeId: member.id });
    await open(page, '/projects');
    const tab = page.getByRole('button', { name: /^Improve \(\d+\)$/ });
    await tab.click();
    await expect(tab).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('link', { name: project.name })).toBeVisible();
    await expect(page.getByRole('region', { name: /^Discover \(/ })).toBeHidden();
    await expectNoSidewaysScroll(page);
    await open(page, `/projects/${project.id}`);
    await expect(page.getByRole('button', { name: 'Siklus bulanan' })).toBeVisible();
    await expectNoSidewaysScroll(page);
    const edit = await openPanel(page, page.getByRole('button', { name: /^Ubah Logo/ }), 'Ubah deliverable');
    await expect(edit.getByLabel(/^Dikerjakan oleh/)).toContainText(`${member.name} · 1 dari 1, penuh`);
    await open(page, '/team');
    await expect(page.getByRole('listitem').filter({ hasText: member.name })).toContainText('1 dari 1 aktif, penuh');
    await expectNoSidewaysScroll(page);
  });
});
