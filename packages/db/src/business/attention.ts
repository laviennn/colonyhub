import { and, asc, eq, gt, inArray, isNull, lt, lte, max, ne, or, sql } from 'drizzle-orm';
import {
  OPEN_LEAD_STAGES,
  PROJECT_STAGES,
  shiftDate,
  sortAttention,
  todayJakarta,
  withoutPrivateText,
  type AttentionKind,
  type ClientAnswer,
  type IsoDate,
  type ProjectStage,
  type RenewalKind,
  type ReviewKind,
} from '@colonyhub/content/business';
import { hasMenuPermission, type MenuKey, type PermissionSubject } from '../menus';
import { articleRevalidationQueue, articleScheduleJobs } from '../schema';
import { contentDue } from './attention-content';
import { reportDue } from './attention-reports';
import { attentionItem, type AttentionContext, type AttentionItem, type AttentionRule } from './attention-shared';
import { openAmount } from './finance-shared';
import { LIST_LIMIT } from './lists';
import { getBusinessDb } from './runtime';
import {
  clientProjects,
  clients,
  invoices,
  leads,
  projectDeliverables,
  projectMilestones,
  proposals,
  publicSyncJobs,
  renewals,
  retainers,
  reviewDecisions,
  reviewLinks,
} from './schema';
import { isDailyWorkerLate } from './worker-runs';

export type { AttentionItem } from './attention-shared';

const within = (today: IsoDate, days: number) => shiftDate(today, { days });
/** Nothing of an anonymized client asks for attention. Also true for a record without a client. */
const isKnown = isNull(clients.anonymizedAt);
const day = (column: unknown) => sql<IsoDate>`${column}`;

/* ------------------------------------------------------------------ rules */

const followUp: AttentionRule = {
  menu: 'clients',
  async find(context) {
    const rows = await getBusinessDb()
      .select({ id: leads.id, dueOn: day(leads.nextActionOn), clientName: clients.name })
      .from(leads)
      .innerJoin(clients, eq(clients.id, leads.clientId))
      .where(and(isKnown, inArray(leads.stage, [...OPEN_LEAD_STAGES]), lte(leads.nextActionOn, within(context.today, 2))))
      .orderBy(asc(leads.nextActionOn), asc(leads.id))
      .limit(LIST_LIMIT);
    return rows.map(({ id, ...row }) =>
      attentionItem(context, { ...row, kind: 'follow_up', menu: 'clients', title: 'Follow-up', href: `/clients?prospek=${id}` }),
    );
  },
};

const proposalExpiring: AttentionRule = {
  menu: 'proposals',
  async find(context) {
    const rows = await getBusinessDb()
      .select({ id: proposals.id, number: proposals.number, dueOn: day(proposals.validUntil), clientName: clients.name })
      .from(proposals)
      .innerJoin(clients, eq(clients.id, proposals.clientId))
      .where(and(isKnown, eq(proposals.status, 'terkirim'), lte(proposals.validUntil, within(context.today, 3))))
      .orderBy(asc(proposals.validUntil), asc(proposals.id))
      .limit(LIST_LIMIT);
    return rows.map(({ id, number, ...row }) =>
      attentionItem(context, {
        ...row,
        kind: 'proposal_expiring',
        menu: 'proposals',
        title: `Proposal ${number} not answered yet`,
        href: `/proposals/${id}`,
      }),
    );
  },
};

const projectDue: AttentionRule = {
  menu: 'projects',
  async find(context) {
    const rows = await getBusinessDb()
      .select({ id: clientProjects.id, name: clientProjects.name, dueOn: day(clientProjects.dueOn), clientName: clients.name })
      .from(clientProjects)
      .innerJoin(clients, eq(clients.id, clientProjects.clientId))
      .where(and(isKnown, eq(clientProjects.status, 'berjalan'), lte(clientProjects.dueOn, within(context.today, 7))))
      .orderBy(asc(clientProjects.dueOn), asc(clientProjects.id))
      .limit(LIST_LIMIT);
    return rows.map(({ id, name, ...row }) =>
      attentionItem(context, { ...row, kind: 'project_due', menu: 'projects', title: `Project ${name}`, href: `/projects/${id}` }),
    );
  },
};

const deliverableDue: AttentionRule = {
  menu: 'projects',
  async find(context) {
    const rows = await getBusinessDb()
      .select({
        projectId: clientProjects.id,
        name: projectDeliverables.title,
        dueOn: day(projectDeliverables.dueOn),
        clientName: clients.name,
      })
      .from(projectDeliverables)
      .innerJoin(clientProjects, eq(clientProjects.id, projectDeliverables.projectId))
      .innerJoin(clients, eq(clients.id, clientProjects.clientId))
      .where(
        and(
          isKnown,
          eq(clientProjects.status, 'berjalan'),
          ne(projectDeliverables.status, 'selesai'),
          lte(projectDeliverables.dueOn, within(context.today, 2)),
        ),
      )
      .orderBy(asc(projectDeliverables.dueOn), asc(projectDeliverables.id))
      .limit(LIST_LIMIT);
    return rows.map(({ projectId, name, ...row }) =>
      attentionItem(context, {
        ...row,
        kind: 'deliverable_due',
        menu: 'projects',
        title: `Deliverable ${name}`,
        href: `/projects/${projectId}`,
      }),
    );
  },
};

/**
 * "Siap ditagih" of the data contract. A project on hold asks for nothing, and of a cancelled one only
 * what was finished can still be billed.
 */
const milestoneToInvoice: AttentionRule = {
  menu: 'finance',
  async find(context) {
    const readyOn = sql`(case when ${projectMilestones.billWhen} = 'tanggal' then ${projectMilestones.dueOn}
      else ${projectMilestones.completedOn} end)`;
    const rows = await getBusinessDb()
      .select({ projectId: clientProjects.id, name: projectMilestones.title, dueOn: day(readyOn), clientName: clients.name })
      .from(projectMilestones)
      .innerJoin(clientProjects, eq(clientProjects.id, projectMilestones.projectId))
      .innerJoin(clients, eq(clients.id, clientProjects.clientId))
      .where(
        and(
          isKnown,
          gt(projectMilestones.amount, 0),
          isNull(projectMilestones.invoiceId),
          or(eq(projectMilestones.billWhen, 'tanggal'), eq(projectMilestones.status, 'selesai')),
          sql`${readyOn} <= ${context.today}::date`,
          or(
            inArray(clientProjects.status, ['berjalan', 'selesai']),
            and(eq(clientProjects.status, 'batal'), eq(projectMilestones.status, 'selesai')),
          ),
        ),
      )
      .orderBy(asc(readyOn), asc(projectMilestones.id))
      .limit(LIST_LIMIT);
    // The invoice is made on the page of the project.
    const canOpenProject = hasMenuPermission(context.subject, 'projects', 'view');
    return rows.map(({ projectId, name, ...row }) =>
      attentionItem(context, {
        ...row,
        kind: 'milestone_to_invoice',
        menu: 'finance',
        title: `Ready to bill: ${name}`,
        href: canOpenProject ? `/projects/${projectId}?bagian=milestone` : '/finance',
      }),
    );
  },
};

const invoiceDraft: AttentionRule = {
  menu: 'finance',
  async find(context) {
    const db = getBusinessDb();
    const [drafts, waiting] = await Promise.all([
      db
        .select({ id: invoices.id, createdAt: invoices.createdAt, clientName: clients.name })
        .from(invoices)
        .innerJoin(clients, eq(clients.id, invoices.clientId))
        .where(and(isKnown, eq(invoices.status, 'draft')))
        .orderBy(asc(invoices.createdAt), asc(invoices.id))
        .limit(LIST_LIMIT),
      // Until someone activates it, a retainer bills nothing.
      db
        .select({ name: retainers.name, createdAt: retainers.createdAt, clientName: clients.name })
        .from(retainers)
        .innerJoin(clients, eq(clients.id, retainers.clientId))
        .where(and(isKnown, eq(retainers.status, 'menunggu')))
        .orderBy(asc(retainers.createdAt), asc(retainers.id))
        .limit(LIST_LIMIT),
    ]);
    const shared = { kind: 'invoice_draft', menu: 'finance' } as const;
    return [
      ...drafts.map(({ id, createdAt, clientName }) =>
        attentionItem(context, {
          ...shared,
          clientName,
          dueOn: todayJakarta(createdAt),
          title: 'Draft invoice not issued yet',
          href: `/finance/invoices/${id}`,
        }),
      ),
      ...waiting.map(({ name, createdAt, clientName }) =>
        attentionItem(context, {
          ...shared,
          clientName,
          dueOn: todayJakarta(createdAt),
          title: `Retainer not activated yet: ${name}`,
          href: '/finance?daftar=retainer',
        }),
      ),
    ];
  },
};

const invoiceDue: AttentionRule = {
  menu: 'finance',
  async find(context) {
    const rows = await getBusinessDb()
      .select({ id: invoices.id, number: invoices.number, dueOn: day(invoices.dueOn), clientName: clients.name })
      .from(invoices)
      .innerJoin(clients, eq(clients.id, invoices.clientId))
      .where(
        and(
          isKnown,
          eq(invoices.status, 'terbit'),
          lte(invoices.dueOn, within(context.today, 3)),
          sql`${openAmount()} > 0`,
        ),
      )
      .orderBy(asc(invoices.dueOn), asc(invoices.id))
      .limit(LIST_LIMIT);
    return rows.map(({ id, number, ...row }) =>
      attentionItem(context, {
        ...row,
        kind: 'invoice_due',
        menu: 'finance',
        title: `Invoice ${number}`,
        href: `/finance/invoices/${id}`,
      }),
    );
  },
};

const RENEWAL_NAMES: Record<RenewalKind, string> = {
  domain: 'Domain ',
  hosting: 'Hosting ',
  lisensi: 'Licence ',
  kontrak: 'Contract ',
  lainnya: '',
};
const CONTRACT_DAYS = 30;

const renewalDue: AttentionRule = {
  menu: 'clients',
  async find(context) {
    const longest = sql`(select max(days) from unnest(${renewals.remindDays}) as days)`;
    const [items, contracts] = await Promise.all([
      getBusinessDb()
        .select({
          clientId: renewals.clientId,
          kind: renewals.kind,
          name: renewals.name,
          dueOn: day(renewals.expiresOn),
          clientName: clients.name,
        })
        .from(renewals)
        .leftJoin(clients, eq(clients.id, renewals.clientId))
        .where(
          and(isKnown, eq(renewals.status, 'aktif'), sql`${renewals.expiresOn} - ${context.today}::date <= ${longest}`),
        )
        .orderBy(asc(renewals.expiresOn), asc(renewals.id))
        .limit(LIST_LIMIT),
      getBusinessDb()
        .select({ clientId: retainers.clientId, name: retainers.name, dueOn: day(retainers.endsOn), clientName: clients.name })
        .from(retainers)
        .innerJoin(clients, eq(clients.id, retainers.clientId))
        .where(and(isKnown, eq(retainers.status, 'aktif'), lte(retainers.endsOn, within(context.today, CONTRACT_DAYS))))
        .orderBy(asc(retainers.endsOn), asc(retainers.id))
        .limit(LIST_LIMIT),
    ]);
    const all = [...items, ...contracts.map((contract) => ({ ...contract, kind: 'kontrak' as const }))];
    return all.map(({ clientId, kind, name, ...row }) =>
      attentionItem(context, {
        ...row,
        kind: 'renewal',
        menu: 'clients',
        title: `${RENEWAL_NAMES[kind]}${name} expires`,
        href: clientId ? `/clients/${clientId}#client-renewals` : '/clients?bagian=perpanjangan',
      }),
    );
  },
};

const QUEUE_LIMIT_MS = 15 * 60 * 1000;

/** The scheduler itself. Without it nothing is published and no draft or email is made. */
const workerLate: AttentionRule = {
  menu: 'settings',
  superadminOnly: true,
  async find({ today, now }) {
    const db = getBusinessDb();
    const before = new Date(now.getTime() - QUEUE_LIMIT_MS);
    const [isLate, articles, refreshes, workRefreshes] = await Promise.all([
      isDailyWorkerLate(now),
      db
        .select({ id: articleScheduleJobs.id })
        .from(articleScheduleJobs)
        .where(and(eq(articleScheduleJobs.status, 'pending'), lt(articleScheduleJobs.scheduledAt, before)))
        .limit(1),
      db
        .select({ id: articleRevalidationQueue.id })
        .from(articleRevalidationQueue)
        .where(and(inArray(articleRevalidationQueue.status, ['pending', 'failed']), lt(articleRevalidationQueue.createdAt, before)))
        .limit(1),
      db
        .select({ id: publicSyncJobs.id })
        .from(publicSyncJobs)
        .where(and(ne(publicSyncJobs.status, 'terkirim'), lt(publicSyncJobs.createdAt, before)))
        .limit(1),
    ]);
    const titles = [
      isLate ? 'The daily scheduler has not succeeded for 26 hours' : null,
      articles.length > 0 ? 'A scheduled article is not published yet' : null,
      refreshes.length > 0 ? 'A site refresh is pending' : null,
      workRefreshes.length > 0 ? 'Portfolio or testimonial changes have not reached the site yet' : null,
    ].filter((title) => title !== null);
    return titles.map((title) => ({
      kind: 'worker_late' as const,
      state: 'terlambat' as const,
      title,
      clientName: null,
      dueOn: today,
      href: '/settings#scheduler',
      menu: 'settings' as const,
    }));
  },
};

/** One entry per kind of reminder, checked against the permissions of the reader. */
const RULES: Partial<Record<AttentionKind, AttentionRule>> = {
  follow_up: followUp,
  proposal_expiring: proposalExpiring,
  project_due: projectDue,
  deliverable_due: deliverableDue,
  milestone_to_invoice: milestoneToInvoice,
  invoice_draft: invoiceDraft,
  invoice_due: invoiceDue,
  renewal: renewalDue,
  report_due: reportDue,
  content_due: contentDue,
  worker_late: workerLate,
};

const mayUse = (subject: PermissionSubject, { menu, superadminOnly }: AttentionRule) =>
  superadminOnly ? subject.isSuperAdmin : hasMenuPermission(subject, menu, 'view');

/** Whether any reminder can exist for this person at all. */
export function hasAttentionItems(subject: PermissionSubject): boolean {
  return Object.values(RULES).some((rule) => mayUse(subject, rule));
}

/** Everything that needs this person, most urgent first. Without a menu, its records are not even read. */
export async function listAttentionItems(context: AttentionContext): Promise<AttentionItem[]> {
  const rules = Object.values(RULES).filter((rule) => mayUse(context.subject, rule));
  const found = await Promise.all(rules.map((rule) => rule.find(context)));
  return sortAttention(found.flat());
}

/* --------------------------------------------------------- the overview */

const ANSWER_MENUS = {
  proposal: 'proposals',
  deliverable: 'projects',
  content: 'content-calendar',
  portfolio: 'portfolio',
  testimonial: 'portfolio',
  report: 'reports',
} as const satisfies Record<ReviewKind, MenuKey>;

const answerKinds = (subject: PermissionSubject) =>
  (Object.keys(ANSWER_MENUS) as ReviewKind[]).filter((kind) => hasMenuPermission(subject, ANSWER_MENUS[kind], 'view'));

export const hasClientAnswers = (subject: PermissionSubject): boolean => answerKinds(subject).length > 0;

const ANSWERS_LIMIT = 100;

/** What clients answered through their links, the latest first. The items of one link are counted together. */
export async function listClientAnswers({
  sinceDays,
  now,
  subject,
}: {
  sinceDays: number;
  now: Date;
  subject: PermissionSubject;
}): Promise<ClientAnswer[]> {
  const kinds = answerKinds(subject);
  if (kinds.length === 0) return [];
  const decidedAt = max(reviewDecisions.decidedAt);
  const rows = await getBusinessDb()
    .select({
      kind: reviewLinks.kind,
      targetId: reviewLinks.targetId,
      projectId: projectDeliverables.projectId,
      clientName: clients.name,
      // The month of the content that was sent, because the calendar shows one month.
      period: sql<string | null>`case when ${reviewLinks.kind} = 'content' then (
        select left(min(item ->> 'plannedOn'), 7) from jsonb_path_query(${reviewLinks.snapshotJson}, '$.items[*]') as item
      ) end`,
      decision: reviewDecisions.decision,
      decidedAt,
      count: sql<number>`count(*)::int`,
    })
    .from(reviewDecisions)
    .innerJoin(reviewLinks, eq(reviewLinks.id, reviewDecisions.linkId))
    .innerJoin(clients, eq(clients.id, reviewLinks.clientId))
    .leftJoin(
      projectDeliverables,
      and(eq(reviewLinks.kind, 'deliverable'), eq(projectDeliverables.id, reviewLinks.targetId)),
    )
    .where(
      and(
        isKnown,
        inArray(reviewLinks.kind, kinds),
        gt(reviewDecisions.decidedAt, new Date(now.getTime() - sinceDays * 24 * 60 * 60 * 1000)),
      ),
    )
    .groupBy(reviewLinks.id, projectDeliverables.projectId, clients.name, reviewDecisions.decision)
    .orderBy(sql`${decidedAt} desc`, asc(reviewLinks.id))
    .limit(ANSWERS_LIMIT);
  return rows.map(({ kind, targetId, projectId, period, clientName, decision, decidedAt: at, count }) => ({
    kind,
    decision,
    count,
    clientName: withoutPrivateText(clientName),
    decidedAt: at!.toISOString(),
    href: answerHref(kind, targetId, projectId, period),
  }));
}

function answerHref(kind: ReviewKind, targetId: string, projectId: string | null, period: string | null): string {
  switch (kind) {
    case 'proposal':
      return `/proposals/${targetId}`;
    case 'deliverable':
      return projectId ? `/projects/${projectId}` : '/projects';
    case 'content':
      return `/content-calendar?klien=${targetId}${period ? `&bulan=${period}` : ''}`;
    case 'portfolio':
      return `/portfolio/${targetId}`;
    case 'testimonial':
      return `/portfolio/testimonials/${targetId}`;
    case 'report':
      return `/reports/${targetId}`;
  }
}

/** How many running projects are in each stage. */
export async function countRunningProjects(): Promise<Record<ProjectStage, number>> {
  const rows = await getBusinessDb()
    .select({ stage: clientProjects.stage, count: sql<number>`count(*)::int` })
    .from(clientProjects)
    .innerJoin(clients, eq(clients.id, clientProjects.clientId))
    .where(and(eq(clientProjects.status, 'berjalan'), isKnown))
    .groupBy(clientProjects.stage);
  const counts = new Map(rows.map(({ stage, count }) => [stage, count]));
  return Object.fromEntries(PROJECT_STAGES.map((stage) => [stage, counts.get(stage) ?? 0])) as Record<ProjectStage, number>;
}
