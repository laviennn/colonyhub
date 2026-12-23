import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { shiftDate, type AttentionKind, type MilestoneInput, type ProjectInput } from '@colonyhub/content/business';
import {
  anonymizeClient,
  articleRevalidationQueue,
  clientProjects,
  completeMilestone,
  countRunningProjects,
  createProject,
  getPostgresDb,
  invoices,
  listAttentionItems,
  listClientAnswers,
  normalizePermissionsForMenus,
  proposals,
  publicSyncJobs,
  retainers,
  reviewDecisions,
  reviewLinks,
  saveDeliverable,
  saveMilestone,
  saveRenewal,
  updateLead,
  updateProject,
  workerRuns,
  type MenuKey,
  type PermissionSubject,
} from '../../index';
import { contentDue } from '../attention-content';
import { reportDue } from '../attention-reports';
import { databaseUrl, done, op } from './client-fixtures';
import { line, setToday, useFinanceDatabase } from './finance-fixture-f1';
import { closeAnyway, decide, useProposalDatabase } from './proposal-fixtures';

const TODAY = '2027-01-06';
const NOW = new Date('2027-01-06T03:00:00Z');
const inDays = (days: number) => shiftDate(TODAY, { days });
const seeing = (...menus: MenuKey[]): PermissionSubject => ({
  isSuperAdmin: false,
  permissions: normalizePermissionsForMenus(Object.fromEntries(menus.map((menu) => [menu, { view: true }])), { isSuperAdmin: false }),
});
const ADMIN: PermissionSubject = { isSuperAdmin: true, permissions: {} };

describe.skipIf(!databaseUrl)('attention items', () => {
  const { state, addLead, addClient, addSent, saveProfile, draft, issue, pay } = useFinanceDatabase(useProposalDatabase());
  const db = () => getPostgresDb();
  afterEach(() => {
    vi.useRealTimers();
  });

  const list = (subject = ADMIN) => listAttentionItems({ today: TODAY, now: NOW, subject });
  const of = async (kind: AttentionKind, subject = ADMIN) =>
    (await list(subject)).filter((item) => item.kind === kind);
  const datesOf = async (kind: AttentionKind) => (await of(kind)).map(({ dueOn, state: at }) => [dueOn, at]);
  const addProject = async (more: Partial<ProjectInput> = {}) =>
    done(
      createProject(
        { clientId: more.clientId ?? (await addClient()).id, name: 'Website', model: 'seed', units: ['creative'], startOn: '2026-12-01', ...more },
        state.actor,
        op(),
      ),
    );
  const addMilestone = (projectId: string, more: Partial<MilestoneInput>) =>
    done(saveMilestone({ projectId, title: 'DP', ...more }, { canSeeMoney: true }, state.actor, op()));

  it('follow_up: open leads up to two days ahead', async () => {
    for (const days of [3, 2, 0, -1]) await addLead({ nextActionOn: inDays(days), contact: `${days + 5}@contoh.test` });
    const lost = await addLead({ nextActionOn: TODAY, contact: 'kalah@contoh.test' });
    await done(updateLead(lost.id, { stage: 'kalah', lostReason: 'Anggaran' }, lost.revision, state.actor, op()));
    expect(await datesOf('follow_up')).toEqual([
      [inDays(-1), 'terlambat'],
      [TODAY, 'hari_ini'],
      [inDays(2), 'mendatang'],
    ]);
    expect((await of('follow_up'))[0]).toMatchObject({ title: 'Follow-up', clientName: 'PT Contoh Satu', menu: 'clients' });
  });

  it('proposal_expiring: sent proposals up to three days ahead', async () => {
    const { proposal } = await addSent();
    const validUntil = (days: number) => db().update(proposals).set({ validUntil: inDays(days) }).where(eq(proposals.id, proposal.id));
    await validUntil(4);
    expect(await of('proposal_expiring')).toEqual([]);
    await validUntil(3);
    expect(await of('proposal_expiring')).toMatchObject([{ state: 'mendatang', href: `/proposals/${proposal.id}`, menu: 'proposals' }]);
    await db().update(proposals).set({ status: 'draft' }).where(eq(proposals.id, proposal.id));
    expect(await of('proposal_expiring')).toEqual([]);
  });

  it('project_due and deliverable_due: running projects only', async () => {
    const project = await addProject({ dueOn: inDays(7) });
    await addProject({ dueOn: inDays(8), clientId: project.clientId });
    for (const [days, status] of [[2, 'belum'], [3, 'belum'], [0, 'selesai'], [-1, 'dikerjakan']] as const) {
      await done(
        saveDeliverable({ projectId: project.id, unit: 'creative', title: `Logo ${days}`, dueOn: inDays(days), status }, state.actor, op()),
      );
    }
    expect(await datesOf('project_due')).toEqual([[inDays(7), 'mendatang']]);
    expect((await of('deliverable_due')).map(({ title, href }) => [title, href])).toEqual([
      ['Deliverable Logo -1', `/projects/${project.id}`],
      ['Deliverable Logo 2', `/projects/${project.id}`],
    ]);
    await done(updateProject(project.id, { status: 'jeda' }, project.revision, state.actor, op()));
    expect([...(await of('project_due')), ...(await of('deliverable_due'))]).toEqual([]);
  });

  it('milestone_to_invoice: a dated one from its day, another one once it is finished', async () => {
    setToday(TODAY);
    const project = await addProject();
    await addMilestone(project.id, { title: 'DP', amount: 5_000_000, billWhen: 'tanggal', dueOn: TODAY });
    await addMilestone(project.id, { title: 'Installment besok', amount: 1_000_000, billWhen: 'tanggal', dueOn: inDays(1) });
    await addMilestone(project.id, { title: 'Tanpa nominal', billWhen: 'tanggal', dueOn: TODAY });
    const last = await addMilestone(project.id, { title: 'Pelunasan', amount: 5_000_000, dueOn: inDays(-3) });
    expect((await of('milestone_to_invoice')).map(({ title, state: at }) => [title, at])).toEqual([['Ready to bill: DP', 'hari_ini']]);

    await done(completeMilestone({ projectId: project.id, id: last.id, expectedRevision: last.revision }, state.actor, op()));
    const both = await of('milestone_to_invoice');
    expect(both.map(({ title }) => title).sort()).toEqual(['Ready to bill: DP', 'Ready to bill: Pelunasan']);
    expect(both).toMatchObject(Array(2).fill({ dueOn: TODAY, href: `/projects/${project.id}?bagian=milestone` }));
    // Someone without projects gets there through Finance.
    expect((await of('milestone_to_invoice', seeing('finance')))[0]!.href).toBe('/finance');

    await db().update(clientProjects).set({ status: 'jeda' }).where(eq(clientProjects.id, project.id));
    expect(await of('milestone_to_invoice')).toEqual([]);
  });

  it('invoice_draft and invoice_due: what is not issued, and what is still open', async () => {
    setToday(TODAY);
    await saveProfile();
    const { id: clientId } = await addClient();
    const add = async (days: number) => done(issue(await draft(clientId, [line(1_000_000)]), inDays(-10), inDays(days)));
    const [paid, soon] = [await add(0), await add(3)];
    await add(4);
    const partly = await add(-1);
    await done(pay(paid.id, inDays(-1), 1_000_000));
    await done(pay(partly.id, inDays(-1), 400_000));
    const waiting = await draft(clientId, [line(99_000_000)]);
    await db().update(invoices).set({ createdAt: new Date('2027-01-04T18:00:00Z') }).where(eq(invoices.id, waiting.id));

    expect((await of('invoice_due')).map(({ title, state: at }) => [title, at])).toEqual([
      [`Invoice ${partly.number}`, 'terlambat'],
      [`Invoice ${soon.number}`, 'mendatang'],
    ]);
    expect(await of('invoice_draft')).toMatchObject([{ dueOn: '2027-01-05', href: `/finance/invoices/${waiting.id}` }]);
    await db()
      .insert(retainers)
      .values({ clientId, name: 'Kelola sosial', linesJson: [line(1)], issueDay: 1, status: 'menunggu', createdAt: new Date('2027-01-05T03:00:00Z') });
    expect((await of('invoice_draft')).map(({ title }) => title)).toContain('Retainer not activated yet: Kelola sosial');
  });

  it('renewal: within its longest reminder, contracts within 30 days', async () => {
    const add = (name: string, days: number, more: object = {}) =>
      done(
        saveRenewal(
          { clientId: null, kind: 'domain', name, expiresOn: inDays(days), payer: 'klien', remindDays: [7, 14], ...more },
          state.actor,
          op(),
        ),
      );
    await add('batas.test', 14);
    await add('jauh.test', 15);
    await add('henti.test', 1, { status: 'dihentikan' });
    await add('lewat.test', -1);
    const { id: clientId } = await addClient();
    const contract = { clientId, linesJson: [line(1)], issueDay: 1, nextPeriod: '2027-01', status: 'aktif' as const, startsOn: '2026-01-01' };
    await db()
      .insert(retainers)
      .values([
        { ...contract, name: 'Kelola sosial', endsOn: inDays(30) },
        { ...contract, name: 'Iklan', endsOn: inDays(31) },
      ]);
    expect((await of('renewal')).map(({ title }) => title)).toEqual([
      'Domain lewat.test expires',
      'Domain batas.test expires',
      'Contract Kelola sosial expires',
    ]);
  });

  it('worker_late: 26 hours without a good run, and a queue that stands still', async () => {
    const ran = async (hoursAgo: number, status: 'ok' | 'error') => {
      const at = new Date(NOW.getTime() - hoursAgo * 3_600_000);
      await db().insert(workerRuns).values({ job: 'business-daily', startedAt: at, finishedAt: at, status });
    };
    const titles = async () => (await of('worker_late')).map(({ title }) => title);
    await ran(27, 'ok');
    await ran(1, 'error');
    expect(await titles()).toEqual(['The daily scheduler has not succeeded for 26 hours']);
    expect(await of('worker_late', seeing('settings', 'clients'))).toEqual([]);
    await ran(26, 'ok');
    expect(await titles()).toEqual([]);

    const [article] = await state.sql`
      WITH author AS (INSERT INTO authors (display_name) VALUES ('Contoh') RETURNING id),
        category AS (INSERT INTO categories (slug, name_en, name_id) VALUES ('contoh', 'Contoh', 'Contoh') RETURNING slug)
      INSERT INTO articles (translation_group_id, locale, slug, title, dek, category_slug, author_id, content_json)
      SELECT gen_random_uuid(), 'id', 'contoh', 'Contoh', '', category.slug, author.id, '[]' FROM author, category
      RETURNING id`;
    const queue = (minutes: number) =>
      db().insert(articleRevalidationQueue).values({
        articleId: article!.id,
        operationKey: `kunci-${minutes}`,
        pathsJson: ['/'],
        createdAt: new Date(NOW.getTime() - minutes * 60_000),
      });
    await queue(15);
    expect(await titles()).toEqual([]);
    await queue(16);
    expect(await titles()).toEqual(['A site refresh is pending']);
    const waiting = { reason: 'portofolio' as const, createdAt: new Date(NOW.getTime() - 16 * 60_000) };
    await db().insert(publicSyncJobs).values([{ ...waiting, status: 'terkirim' }]);
    expect(await titles()).toHaveLength(1);
    await db().insert(publicSyncJobs).values([{ ...waiting, status: 'gagal' }]);
    expect(await titles()).toEqual(['A site refresh is pending', 'Portfolio or testimonial changes have not reached the site yet']);
  });

  it('gives each person only their own menus, and no private text', async () => {
    await saveProfile();
    const lead = await addLead({ clientName: 'Budi 0812-3456-7890', nextActionOn: TODAY });
    await draft(lead.clientId, [line(7_654_321)]);
    const project = await addProject({ clientId: lead.clientId, name: 'Website 10 juta', dueOn: TODAY });
    const kinds = async (subject: PermissionSubject) => (await list(subject)).map(({ kind }) => kind).sort();
    expect(await kinds(seeing('projects'))).toEqual(['project_due']);
    expect(await kinds(seeing('clients'))).toEqual(['follow_up']);
    expect(await kinds(seeing('insights', 'settings'))).toEqual([]);
    expect(await kinds(seeing('finance'))).toEqual(['invoice_draft']);
    const all = await list();
    expect(all.map(({ kind }) => kind)).toEqual(expect.arrayContaining(['follow_up', 'invoice_draft', 'project_due']));
    expect(JSON.stringify(all)).not.toMatch(/0812|7[.,]?654|10 juta/);
    expect(await countRunningProjects()).toEqual({ discover: 1, define: 0, create: 0, improve: 0 });

    // The client is gone, and with it everything that asked for attention.
    await db().update(invoices).set({ status: 'batal', voidReason: 'Salah' });
    const [now] = await db().select().from(clientProjects).where(eq(clientProjects.id, project.id));
    await done(closeAnyway(project.id, now!.revision, state.actor));
    await done(updateLead(lead.id, { stage: 'kalah', lostReason: 'Batal' }, lead.revision, state.actor, op()));
    await done(anonymizeClient(lead.clientId, state.actor, op()));
    expect((await list()).filter(({ kind }) => kind !== 'worker_late')).toEqual([]);
  });

  it('lists the answers of clients for the menus of the reader', async () => {
    const { rawToken, proposal } = await addSent();
    await decide(rawToken, 'revisi');
    const answers = (subject: PermissionSubject, now = new Date()) => listClientAnswers({ sinceDays: 7, now, subject });
    expect(await answers(seeing('proposals'))).toMatchObject([
      { kind: 'proposal', decision: 'revisi', count: 1, clientName: 'PT Contoh Satu', href: `/proposals/${proposal.id}` },
    ]);
    expect(await answers(seeing('projects', 'clients'))).toEqual([]);
    expect(await answers(ADMIN, new Date(Date.now() + 8 * 24 * 3_600_000))).toEqual([]);
  });

  it('links an answer to the record that was answered, and content to its month', async () => {
    const { id: clientId } = await addClient();
    const tokenHash = () => crypto.randomBytes(32).toString('hex');
    const add = async (kind: 'content' | 'portfolio' | 'testimonial', snapshotJson: object) => {
      const targetId = kind === 'content' ? clientId : op();
      const [link] = await db()
        .insert(reviewLinks)
        .values({ kind, targetId, clientId, locale: 'id', snapshotJson, snapshotHash: tokenHash(), tokenHash: tokenHash(), expiresAt: inTwoWeeks, createdBy: state.actor.userId! })
        .returning();
      await db().insert(reviewDecisions).values({ linkId: link!.id, itemRef: 'utama', decision: 'setuju', decidedByName: 'Budi Contoh', decidedAt: new Date() });
      return targetId;
    };
    const inTwoWeeks = new Date(Date.now() + 14 * 24 * 3_600_000);
    await add('content', { items: [{ plannedOn: null }, { plannedOn: '2027-02-03' }, { plannedOn: '2027-01-30' }] });
    const work = await add('portfolio', {});
    const quote = await add('testimonial', {});
    const hrefs = (await listClientAnswers({ sinceDays: 7, now: new Date(), subject: ADMIN })).map(({ href }) => href).sort();
    expect(hrefs).toEqual([`/content-calendar?klien=${clientId}&bulan=2027-01`, `/portfolio/${work}`, `/portfolio/testimonials/${quote}`].sort());
  });

  it('stays quick with 200 clients and 2,000 deliverables', async () => {
    await state.sql`INSERT INTO clients (name, kind, first_source, last_activity_on)
      SELECT 'PT Contoh ' || n, 'perusahaan', 'lainnya', ${TODAY}::date FROM generate_series(1, 200) n`;
    await state.sql`INSERT INTO client_projects (client_id, name, model, units, stage, start_on, due_on)
      SELECT id, 'Proyek', 'seed', '{creative}', 'create', '2026-12-01', ${TODAY}::date FROM clients`;
    await state.sql`INSERT INTO project_deliverables (project_id, unit, title, due_on, sort)
      SELECT id, 'creative', 'Logo ' || n, ${TODAY}::date + n, n FROM client_projects, generate_series(1, 10) n`;
    await list();
    const start = performance.now();
    const items = await list();
    expect(performance.now() - start).toBeLessThan(300);
    expect(items.filter(({ kind }) => kind === 'deliverable_due')).toHaveLength(400);
  });

  const hasMigration = (name: string) => fs.existsSync(path.join(import.meta.dirname, '../../../drizzle', name));

  it.skipIf(!hasMigration('0010_content_kol.sql'))('content_due: unapproved content up to two days ahead', async () => {
    const { id } = await addClient();
    for (const [title, days, status] of [
      ['Batas', 2, 'ide'],
      ['Jauh', 3, 'ide'],
      ['Setuju', 0, 'disetujui'],
      ['Lewat', -1, 'dikerjakan'],
    ] as const) {
      await state.sql`INSERT INTO content_items (client_id, channel, format, title, status, planned_on)
        VALUES (${id}, 'instagram', 'reels', ${title}, ${status}, ${inDays(days)})`;
    }
    const items = await contentDue.find({ today: TODAY, now: NOW, subject: ADMIN });
    expect(items.map(({ title, state: at }) => [title, at])).toEqual([
      ['Content Lewat not approved yet', 'terlambat'],
      ['Content Batas not approved yet', 'mendatang'],
    ]);
  });

  it.skipIf(!hasMigration('0011_reports_showcase.sql'))('report_due: last month of Grow and Scale, until it is shared', async () => {
    const project = await addProject({ name: 'Kelola', model: 'grow' });
    await addProject({ clientId: project.clientId, name: 'Baru', model: 'scale', startOn: '2027-01-01' });
    await addProject({ clientId: project.clientId, name: 'Situs', model: 'seed' });
    const due = (today: string) => reportDue.find({ today, now: NOW, subject: ADMIN });
    expect(await due('2027-01-05')).toMatchObject([{ title: 'Monthly report Kelola', state: 'hari_ini', href: `/reports?project=${project.id}` }]);
    expect(await due(TODAY)).toMatchObject([{ state: 'terlambat' }]);
    await state.sql`INSERT INTO client_reports (client_id, project_id, period, locale, status, content_json, shared_at)
      VALUES (${project.clientId}, ${project.id}, '2026-12', 'id', 'dibagikan', '{}', now())`;
    expect(await due(TODAY)).toEqual([]);
  });
});
