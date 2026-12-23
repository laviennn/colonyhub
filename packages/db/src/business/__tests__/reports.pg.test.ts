import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { endOfDayJakarta, shiftDate, todayJakarta, type ReportContent } from '@colonyhub/content/business';
import {
  clientReports,
  createProject,
  deleteReport,
  getPostgresDb,
  getReport,
  getReviewByToken,
  listReports,
  reissueReviewLink,
  reviewLinks,
  saveReport,
  shareReport,
  submitReviewDecisions,
  suggestReportMetrics,
  type ReportRecord,
} from '../../index';
import { databaseUrl, done, op, refused, useClientDatabase } from './client-fixtures';

const content = (overrides: Partial<ReportContent> = {}): ReportContent => ({
  metrics: [{ label: 'Pengunjung', value: '1.200', previous: null, source: 'GA4, 1 sampai 31 Januari 2027' }],
  result: 'Pengunjung naik.',
  cause: 'Artikel baru.',
  nextSteps: ['Tulis dua artikel lagi'],
  ...overrides,
});

describe.skipIf(!databaseUrl)('client reports', () => {
  const { state, addClient, overlap } = useClientDatabase();
  const addProject = async (clientId?: string) =>
    done(
      createProject(
        { clientId: clientId ?? (await addClient()).id, name: 'Website baru', model: 'grow', units: ['growth'], startOn: '2027-01-08' },
        state.actor,
        op(),
      ),
    );
  const save = (projectId: string, more: Partial<Parameters<typeof saveReport>[0]> = {}) =>
    saveReport({ projectId, period: '2027-01', content: content(), ...more }, state.actor, op());
  const share = (report: ReportRecord, operationId = op()) => shareReport(report.id, report.revision, state.actor, operationId);
  const now = async (id: string) => (await getReport(id))!.report;

  it('has one report per project and month', async () => {
    const project = await addProject();
    const report = await done(save(project.id));
    expect(report).toMatchObject({ clientId: project.clientId, locale: 'id', status: 'draft', revision: 1 });
    expect(await save(project.id)).toEqual(refused('report_exists'));
    const february = await done(save(project.id, { period: '2027-02' }));
    expect(await save(project.id, { id: february.id, expectedRevision: 1 })).toEqual(refused('report_exists'));
    expect((await listReports({ q: 'website' })).items.map(({ period }) => period)).toEqual(['2027-02', '2027-01']);
    const other = await addProject(project.clientId);
    expect(await save(other.id, { id: february.id, expectedRevision: 1 })).toEqual(refused('report_project_fixed'));
  });

  it('keeps the second of two that are saved at once out', async () => {
    const project = await addProject();
    const [first, second] = await overlap(project.clientId, () => save(project.id), () => save(project.id));
    expect([first.ok, second]).toEqual([true, refused('report_exists')]);
  });

  it('is not shared while something is missing', async () => {
    const project = await addProject();
    let report = await done(save(project.id));
    const metric = content().metrics[0]!;
    for (const [missing, path] of [
      [{ result: '' }, 'result'],
      [{ cause: '' }, 'cause'],
      [{ nextSteps: [] }, 'nextSteps'],
      [{ metrics: [{ ...metric, source: '' }] }, 'metrics.0.source'],
    ] as [Partial<ReportContent>, string][]) {
      report = await done(save(project.id, { id: report.id, expectedRevision: report.revision, content: content(missing) }));
      const answer = await share(report);
      expect(answer).toEqual(refused('report_incomplete'));
      expect(Object.keys((answer as { issues: object }).issues)).toEqual([path]);
    }
    expect(await getPostgresDb().select().from(reviewLinks)).toEqual([]);
  });

  it('is read for 90 days through a link that takes no answer', async () => {
    const project = await addProject();
    const report = await done(save(project.id));
    const operationId = op();
    const shared = await done(share(report, operationId));
    expect(await done(share(report, operationId))).toEqual({ linkId: shared.linkId, rawToken: null });
    const read = (await getReviewByToken(shared.rawToken!))!;
    expect(read).toMatchObject({
      state: 'aktif',
      link: {
        kind: 'report',
        expiresAt: endOfDayJakarta(shiftDate(todayJakarta(), { days: 90 })),
        snapshot: { clientName: 'PT Contoh Satu', projectName: 'Website baru', period: '2027-01', content: content() },
      },
    });
    const decisions = [{ itemRef: 'utama', decision: 'setuju' as const, note: null, payload: null }];
    expect(await submitReviewDecisions({ rawToken: shared.rawToken!, name: 'Budi Contoh', decisions })).toEqual({ ok: false, reason: 'invalid' });
    expect((await getReviewByToken(shared.rawToken!))!.state).toBe('aktif');
    expect(await share(await now(report.id))).toEqual(refused('report_shared'));
    const again = await done(reissueReviewLink(shared.linkId, state.actor, op()));
    expect((await getReviewByToken(again.rawToken!))!.state).toBe('aktif');
    expect(await getReviewByToken(shared.rawToken!)).toBeNull();
  });

  it('closes the link of a report that is changed, for good', async () => {
    const project = await addProject();
    const { linkId, rawToken } = await done(share(await done(save(project.id))));
    const report = (await listReports()).items[0]!;
    const shared = await now(report.id);
    expect(await save(project.id, { id: shared.id, expectedRevision: 1 })).toMatchObject({ reason: 'conflict' });
    expect(await deleteReport(shared.id, shared.revision, state.actor, op())).toEqual(refused('report_not_draft'));
    const changed = await done(save(project.id, { id: shared.id, expectedRevision: shared.revision, content: content({ result: 'Lain' }) }));
    expect(changed).toMatchObject({ status: 'draft', sharedAt: null });
    expect((await getReviewByToken(rawToken!))!).toMatchObject({ state: 'dicabut', link: { snapshot: null } });
    expect(await reissueReviewLink(linkId, state.actor, op())).toEqual(refused('link_replaced'));
    await done(deleteReport(changed.id, changed.revision, state.actor, op()));
    expect(await getPostgresDb().select().from(clientReports).where(eq(clientReports.id, changed.id))).toEqual([]);
  });

  // Phase 6 adds the numbers of content and creators to METRIC_SOURCES.
  it('suggests nothing while no other module has numbers', async () => {
    expect(await suggestReportMetrics((await addProject()).id, '2027-01')).toEqual([]);
  });
});
