import { and, desc, eq, inArray, isNull, ne } from 'drizzle-orm';
import {
  endOfDayJakarta,
  MAIN_ITEM,
  reportContentSchema,
  SHOWCASE_MESSAGES,
  shiftDate,
  todayJakarta,
  type ClientLocale,
  type Period,
  type ProjectStatus,
  type ReportContent,
  type ReportInput,
  type ReportSnapshot,
  type ReportStatus,
  type ReviewRevokeReason,
  type ReviewState,
  type ShowcaseRefusalCode,
  type UnitSlug,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { projects } from '../schema';
import { changedFields, clearInputHashes, conflict, invalid, NOT_FOUND, recordClientActivity } from './client-lock';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesText, type LimitedList } from './lists';
import { lockProject } from './projects';
import { creatorResults, publishedContent, type MetricSource } from './report-metrics';
import { createReviewLink, replaceReviewLinks, reviewState, type ReviewKindRules } from './review-links';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clientProjects, clientReports, clients, reviewDecisions, reviewLinks } from './schema';

/* Monthly reports for clients. Someone writes what the numbers mean before the client gets one. */

const REPORT_DAYS = 90;
const lastMoment = (now: Date) => endOfDayJakarta(shiftDate(todayJakarta(now), { days: REPORT_DAYS }));

export type ReportRecord = typeof clientReports.$inferSelect;

export const showcaseRefusal = (code: ShowcaseRefusalCode, issues?: Record<string, string>) =>
  invalid(code, SHOWCASE_MESSAGES[code], issues);

/** A link of a report, a portfolio or a testimonial, as the screens of colonyhub show it. */
export type ShowcaseLink = {
  id: string;
  state: ReviewState;
  expiresAt: Date;
  revokeReason: ReviewRevokeReason | null;
  firstOpenedAt: Date | null;
  createdAt: Date;
  decisions: { decision: 'setuju' | 'revisi' | 'tolak'; note: string | null; decidedByName: string; decidedAt: Date }[];
};

/** The links of these records, the newest first. */
export async function showcaseLinks(
  kind: 'report' | 'portfolio' | 'testimonial',
  targetIds: string[],
): Promise<Map<string, ShowcaseLink[]>> {
  const found = new Map<string, ShowcaseLink[]>();
  if (targetIds.length === 0) return found;
  const db = getBusinessDb();
  const ours = and(eq(reviewLinks.kind, kind), inArray(reviewLinks.targetId, targetIds));
  const [links, decisions] = await Promise.all([
    db.select().from(reviewLinks).where(ours).orderBy(desc(reviewLinks.createdAt)),
    db
      .select()
      .from(reviewDecisions)
      .where(inArray(reviewDecisions.linkId, db.select({ id: reviewLinks.id }).from(reviewLinks).where(ours))),
  ]);
  const now = new Date();
  for (const { id, targetId, expiresAt, revokedAt, revokeReason, firstOpenedAt, createdAt } of links) {
    const its = decisions.filter(({ linkId }) => linkId === id);
    const link: ShowcaseLink = {
      id,
      state: reviewState({ revokedAt, expiresAt }, its, now),
      expiresAt,
      revokeReason,
      firstOpenedAt,
      createdAt,
      decisions: its.map(({ decision, note, decidedByName, decidedAt }) => ({ decision, note, decidedByName, decidedAt })),
    };
    found.set(targetId, [...(found.get(targetId) ?? []), link]);
  }
  return found;
}

/* ---------------------------------------------------------------- reading */

export type ReportListItem = Pick<ReportRecord, 'id' | 'period' | 'status' | 'sharedAt' | 'updatedAt'> & {
  clientName: string;
  projectName: string;
};

/** The latest month first. `q` looks in the names of the project and the client. */
export async function listReports(
  filter: { q?: string; status?: ReportStatus; period?: Period; projectId?: string; clientId?: string } = {},
): Promise<LimitedList<ReportListItem>> {
  const { q, status, period, projectId, clientId } = filter;
  if (!isUsableFilter({ ids: [projectId, clientId] })) return limitedList<ReportListItem>([]);
  return limitedList(
    await getBusinessDb()
      .select({
        id: clientReports.id,
        period: clientReports.period,
        status: clientReports.status,
        sharedAt: clientReports.sharedAt,
        updatedAt: clientReports.updatedAt,
        clientName: clients.name,
        projectName: clientProjects.name,
      })
      .from(clientReports)
      .innerJoin(clients, eq(clients.id, clientReports.clientId))
      .innerJoin(clientProjects, eq(clientProjects.id, clientReports.projectId))
      .where(
        and(
          status ? eq(clientReports.status, status) : undefined,
          period ? eq(clientReports.period, period) : undefined,
          projectId ? eq(clientReports.projectId, projectId) : undefined,
          clientId ? eq(clientReports.clientId, clientId) : undefined,
          matchesText(q, clientProjects.name, clients.name),
        ),
      )
      .orderBy(desc(clientReports.period), clients.name, clientReports.id)
      .limit(LIST_LIMIT + 1),
  );
}

export type ReportDetail = {
  report: ReportRecord;
  clientName: string;
  projectName: string;
  links: ShowcaseLink[];
};

export async function getReport(id: string): Promise<ReportDetail | null> {
  if (!isUuid(id)) return null;
  const [found] = await getBusinessDb()
    .select({ report: clientReports, clientName: clients.name, projectName: clientProjects.name })
    .from(clientReports)
    .innerJoin(clients, eq(clients.id, clientReports.clientId))
    .innerJoin(clientProjects, eq(clientProjects.id, clientReports.projectId))
    .where(eq(clientReports.id, id));
  return found ? { ...found, links: (await showcaseLinks('report', [found.report.id])).get(found.report.id) ?? [] } : null;
}

export type ShowcaseProject = {
  /** The language of the client. */
  locale: ClientLocale;
  id: string;
  clientId: string;
  clientName: string;
  name: string;
  units: UnitSlug[];
  status: ProjectStatus;
  /** The page in the portfolio that was made from it. */
  portfolioId: string | null;
};

/** The projects to pick from in these screens, for people who may not see the projects themselves. */
export async function listShowcaseProjects(): Promise<ShowcaseProject[]> {
  return getBusinessDb()
    .select({
      id: clientProjects.id,
      clientId: clientProjects.clientId,
      clientName: clients.name,
      locale: clients.locale,
      name: clientProjects.name,
      units: clientProjects.units,
      status: clientProjects.status,
      portfolioId: projects.id,
    })
    .from(clientProjects)
    .innerJoin(clients, eq(clients.id, clientProjects.clientId))
    .leftJoin(projects, eq(projects.clientProjectId, clientProjects.id))
    .where(and(isNull(clients.anonymizedAt), ne(clientProjects.status, 'batal')))
    .orderBy(desc(clientProjects.createdAt), clientProjects.id)
    .limit(LIST_LIMIT);
}

/**
 * What colonyhub already knows about that month. It is offered, and only counts once someone adds it.
 */
const METRIC_SOURCES: readonly MetricSource[] = [publishedContent, creatorResults];

export async function suggestReportMetrics(projectId: string, period: Period): Promise<ReportContent['metrics']> {
  if (!isUuid(projectId)) return [];
  return (await Promise.all(METRIC_SOURCES.map((read) => read(projectId, period)))).flat();
}

/* ---------------------------------------------------------------- writing */

async function findReport(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ReportRecord | null> {
  if (!isUuid(id)) return null;
  const [report] = await tx.select().from(clientReports).where(eq(clientReports.id, id));
  return report ?? null;
}

async function lockReport(tx: BusinessTx, id: string) {
  const found = await findReport(tx, id);
  if (!found) return NOT_FOUND;
  const locked = await lockProject(tx, found.projectId);
  if ('ok' in locked) return locked;
  const [report] = await tx.select().from(clientReports).where(eq(clientReports.id, found.id)).for('no key update');
  return report ? { ...locked, report } : NOT_FOUND;
}

/** A change to a report that was shared closes its link: the client must not read half of a new version. */
export async function saveReport(
  input: ReportInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ReportRecord>> {
  const { id, projectId, period, content, expectedRevision } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'report.save',
    input: { id, projectId, period, content, expectedRevision },
    run: async (tx) => {
      const locked = id === undefined ? await lockProject(tx, projectId) : await lockReport(tx, id);
      if ('ok' in locked) return id === undefined && locked === NOT_FOUND ? showcaseRefusal('project_not_found') : locked;
      const { client, project } = locked;
      const report = 'report' in locked ? (locked.report as ReportRecord) : null;
      if (report && report.revision !== expectedRevision) return conflict(report.revision);
      if (project.id !== projectId.toLowerCase()) return showcaseRefusal('report_project_fixed');
      const [taken] = await tx
        .select({ id: clientReports.id })
        .from(clientReports)
        .where(
          and(
            eq(clientReports.projectId, project.id),
            eq(clientReports.period, period),
            report ? ne(clientReports.id, report.id) : undefined,
          ),
        );
      if (taken) return showcaseRefusal('report_exists', { period: SHOWCASE_MESSAGES.report_exists });
      const values = { period, contentJson: content };
      if (!report) {
        const [created] = await tx
          .insert(clientReports)
          .values({ ...values, clientId: client.id, projectId: project.id, locale: client.locale })
          .returning({ id: clientReports.id });
        await writeAudit(tx, { actor, action: 'report.create', entityType: 'report', entityId: created!.id });
        return { entityId: created!.id };
      }
      await tx
        .update(clientReports)
        .set({ ...values, status: 'draft', sharedAt: null, revision: report.revision + 1, updatedAt: new Date() })
        .where(eq(clientReports.id, report.id));
      await replaceReviewLinks(tx, { kind: 'report', targetId: report.id }, actor);
      const fields = changedFields(report, values);
      await writeAudit(tx, { actor, action: 'report.update', entityType: 'report', entityId: report.id, fields });
      return { entityId: report.id };
    },
    load: findReport,
  });
}

/** `rawToken` is in this answer only, as with `sendProposal`. */
export async function shareReport(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ linkId: string; rawToken: string | null }>> {
  return withToken((keep) =>
    runMutation({
      actor,
      operationId,
      kind: 'report.share',
      input: { id, expectedRevision },
      run: async (tx) => {
        const locked = await lockReport(tx, id);
        if ('ok' in locked) return locked;
        const { client, project, report } = locked;
        if (report.revision !== expectedRevision) return conflict(report.revision);
        if (report.status !== 'draft') return showcaseRefusal('report_shared');
        const checked = reportContentSchema.safeParse(report.contentJson);
        if (!checked.success) {
          const issues = Object.fromEntries(checked.error.issues.map(({ path, message }) => [path.join('.') || '_', message]));
          return showcaseRefusal('report_incomplete', issues);
        }
        const now = new Date();
        const today = todayJakarta(now);
        await tx
          .update(clientReports)
          .set({ status: 'dibagikan', sharedAt: now, revision: report.revision + 1, updatedAt: now })
          .where(eq(clientReports.id, report.id));
        const snapshot: ReportSnapshot = {
          clientName: client.name,
          projectName: project.name,
          period: report.period,
          sharedOn: today,
          content: checked.data,
        };
        const link = await createReviewLink(tx, {
          kind: 'report',
          targetId: report.id,
          clientId: client.id,
          locale: report.locale,
          snapshot,
          expiresAt: lastMoment(now),
          actor,
        });
        keep(link.rawToken);
        await recordClientActivity(tx, client.id, today);
        await writeAudit(tx, { actor, action: 'report.share', entityType: 'report', entityId: report.id, fields: ['status'] });
        return { entityId: link.linkId };
      },
      load: async (_tx, linkId) => ({ linkId }),
    }),
  );
}

/** Adds the token of a new link to the first answer, and null to a retry. */
export async function withToken<T extends object>(
  run: (keep: (rawToken: string) => void) => Promise<MutationResult<T>>,
): Promise<MutationResult<T & { rawToken: string | null }>> {
  let rawToken: string | null = null;
  const result = await run((token) => {
    rawToken = token;
  });
  if (!result.ok) return result;
  return { ...result, value: { ...result.value, rawToken: result.replayed ? null : rawToken } };
}

export async function deleteReport(
  id: string,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<{ id: string }>> {
  return runMutation({
    actor,
    operationId,
    kind: 'report.delete',
    input: { id, expectedRevision },
    run: async (tx) => {
      const locked = await lockReport(tx, id);
      if ('ok' in locked) return locked;
      const { report } = locked;
      if (report.revision !== expectedRevision) return conflict(report.revision);
      if (report.status !== 'draft') return showcaseRefusal('report_not_draft');
      await tx.delete(clientReports).where(eq(clientReports.id, report.id));
      await clearInputHashes(tx, [report.id]);
      await writeAudit(tx, { actor, action: 'report.delete', entityType: 'report', entityId: report.id });
      return { entityId: report.id };
    },
    load: async (_tx, reportId) => ({ id: reportId }),
  });
}

/** A client only reads a report. Its one item never gets an answer, so the link stays open until its last day. */
export const reportReview: ReviewKindRules = {
  itemRefs: () => [MAIN_ITEM],
  accepts: () => false,
  lock: async (tx, { link, client }) => {
    const found = await findReport(tx, link.targetId);
    if (!found || found.clientId !== client.id) return null;
    await tx.select({ id: clientProjects.id }).from(clientProjects).where(eq(clientProjects.id, found.projectId)).for('no key update');
    const [report] = await tx.select().from(clientReports).where(eq(clientReports.id, found.id)).for('no key update');
    if (!report) return null;
    return {
      isOpen: () => false,
      apply: async () => {},
      renewUntil: (now): Date | MutationFailure =>
        report.status === 'dibagikan' ? lastMoment(now) : showcaseRefusal('report_not_shared'),
    };
  },
};
