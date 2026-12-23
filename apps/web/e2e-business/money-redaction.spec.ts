import type { Page } from '@playwright/test';
import { todayJakarta } from '@colonyhub/content/business';
import { accountOf } from './roles';
import { SESSION_COOKIE } from './api';
import { expect, expectPanelClosed, open, openPanel, test } from './fixtures';
import { CC_URL } from './settings';

/** Someone who runs projects and the team, but has no `finance:view`. */
test.use({ role: 'projectsNoMoney' });

const SECRET = 7_654_321;
const MONEY = /amount|default_?rate|rate_?unit|7[.,]?654[.,]?321/i;

/** The page as HTML and as the data that a navigation inside the app asks for. */
async function sourcesOf(path: string): Promise<string[]> {
  const cookie = `${SESSION_COOKIE}=${accountOf('projectsNoMoney').token}`;
  const responses = await Promise.all([
    fetch(`${CC_URL}${path}`, { headers: { cookie } }),
    fetch(`${CC_URL}${path}?_rsc=1`, { headers: { cookie, rsc: '1' } }),
  ]);
  for (const { status } of responses) expect(status).toBe(200);
  return Promise.all(responses.map((response) => response.text()));
}

/** Every answer of the business API that this page gets. */
function recordAnswers(page: Page): Promise<string>[] {
  const answers: Promise<string>[] = [];
  page.on('response', (response) => {
    if (response.url().includes('/api/business/')) answers.push(response.text().catch(() => ''));
  });
  return answers;
}

test('no page or answer holds an amount, and saving without seeing it keeps it', async ({ page, api, data }) => {
  const member = await data.addMember({ defaultRate: SECRET, rateUnit: 'proyek' });
  const project = await data.addProject({ leadMemberId: member.id });
  const work = { assigneeId: member.id, status: 'dikerjakan' as const, dueOn: todayJakarta() };
  const deliverable = await data.addDeliverable(project.id, work);
  const milestone = await data.addMilestone(project.id, { amount: SECRET });

  for (const [path, shown] of [
    ['/', deliverable.title],
    ['/projects', project.name],
    [`/projects/${project.id}`, milestone.title],
    ['/team', member.name],
  ] as const) {
    for (const source of await sourcesOf(path)) {
      expect(source).toContain(shown);
      expect(source).not.toMatch(MONEY);
    }
  }
  for (const path of ['projects', `projects/${project.id}`, 'projects/assignees', 'team', `team/${member.id}`]) {
    const { status, body } = await api.get(`/api/business/${path}`);
    expect(status).toBe(200);
    expect(JSON.stringify(body)).not.toMatch(MONEY);
  }

  const answers = recordAnswers(page);
  await open(page, `/projects/${project.id}`);
  await page.getByRole('button', { name: 'Milestone', exact: true }).click();
  const step = await openPanel(page, page.getByRole('button', { name: `Ubah ${milestone.title}` }), 'Ubah milestone');
  await expect(step.getByLabel(/Nominal|Ditagih/)).toHaveCount(0);
  await step.getByLabel('Nama milestone').fill('Desain disetujui');
  await step.getByRole('button', { name: 'Simpan milestone' }).click();
  await expectPanelClosed(page);

  await open(page, '/team');
  const person = await openPanel(page, page.getByRole('button', { name: `Buka ${member.name}` }), member.name);
  await person.getByRole('button', { name: 'Ubah', exact: true }).click();
  await expect(person.getByLabel(/[Tt]arif/)).toHaveCount(0);
  await person.getByLabel('Paling banyak deliverable aktif').fill('7');
  await person.getByRole('button', { name: 'Simpan anggota' }).click();
  await expect(person.getByRole('status').filter({ hasText: 'Perubahan tersimpan.' })).toBeVisible();
  expect(answers.length).toBeGreaterThan(2);
  for (const answer of await Promise.all(answers)) expect(answer).not.toMatch(MONEY);

  expect((await data.project(project.id))!.milestones.items).toMatchObject([{ title: 'Desain disetujui', amount: SECRET }]);
  expect(await data.member(member.id)).toMatchObject({ maxActive: 7, defaultRate: SECRET, rateUnit: 'proyek' });
  const refused = await api.change(`/api/business/projects/${project.id}/milestones/${milestone.id}`, 2, {
    title: 'Desain disetujui',
    amount: 1,
  });
  expect(refused).toMatchObject({ status: 403, body: { code: 'finance_required' } });
});
