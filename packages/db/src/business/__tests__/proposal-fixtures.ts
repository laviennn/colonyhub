import crypto from 'node:crypto';
import { and, eq, inArray } from 'drizzle-orm';
import {
  randomUuid,
  shiftDate,
  todayJakarta,
  type IsoDate,
  type ProposalDraft,
  type ReviewDecision,
} from '@colonyhub/content/business';
import {
  clientProjects,
  closeProject,
  createReviewLink,
  getPostgresDb,
  proposals,
  saveProposal,
  sendProposal,
  submitReviewDecisions,
  type Actor,
  type DecisionInput,
  type LeadRecord,
  type MutationResult,
  type ProjectRecord,
  type ProposalRecord,
} from '../../index';
import { done, op, useClientDatabase } from './client-fixtures';

/** A Seed proposal of 10,000,000 in two installments that can be sent. */
export function readyDraft(overrides: Partial<ProposalDraft> = {}): ProposalDraft {
  const milestoneId = randomUuid();
  const [plan, design] = [randomUuid(), randomUuid()];
  const installment = { id: '', label: 'Termin', amount: 5_000_000, milestoneId: null, dueOn: null };
  return {
    title: 'Website perusahaan',
    model: 'seed',
    locale: 'id',
    units: ['strategy', 'creative'],
    summary: '',
    headings: [
      { id: plan, title: 'Strategi', unit: 'strategy' },
      { id: design, title: 'Desain', unit: 'creative' },
    ],
    scope: [
      { id: randomUuid(), headingId: plan, text: 'Riset pasar' },
      { id: randomUuid(), headingId: design, text: 'Logo' },
      { id: randomUuid(), headingId: design, text: 'Desain halaman' },
    ],
    exclusions: [{ id: randomUuid(), text: 'Foto produk' }],
    monthly: null,
    assumptions: '',
    lines: [
      { id: randomUuid(), unit: 'creative', kind: 'jasa', billing: 'sekali', description: 'Website', amount: 10_000_000 },
    ],
    milestones: [{ id: milestoneId, title: 'Website tayang', dueOn: null }],
    installments: [
      { ...installment, id: randomUuid() },
      { ...installment, id: randomUuid(), milestoneId },
    ],
    ...overrides,
  };
}

export const answer = (decision: ReviewDecision, overrides: Partial<DecisionInput> = {}): DecisionInput => ({
  itemRef: 'utama',
  decision,
  note: decision === 'setuju' ? null : 'Tolong ganti harganya',
  payload: null,
  ...overrides,
});

export const decide = (rawToken: string, decision: ReviewDecision, overrides: Partial<DecisionInput> = {}, name = 'Budi Contoh') =>
  submitReviewDecisions({ rawToken, name, decisions: [answer(decision, overrides)] });

export const stored = (itemRef = 'utama') => ({ ok: true, results: [{ itemRef, status: 'tersimpan' }] });
export const answered = (status: string) => ({ ok: true, results: [{ itemRef: 'utama', status }] });
export const CLOSED = { ok: false, reason: 'closed' };

/** Closes a project whatever is unfinished, like someone who confirms the question. */
export async function closeAnyway(id: string, revision: number, actor: Actor): Promise<MutationResult<ProjectRecord>> {
  let result = await closeProject(id, {}, revision, actor, op());
  while (!result.ok && result.reason === 'invalid' && result.openItems) {
    result = await closeProject(id, { confirmOpenItems: result.openItems }, revision, actor, op());
  }
  return result;
}

export type SentProposal = { proposal: ProposalRecord; lead: LeadRecord; linkId: string; rawToken: string };

export function useProposalDatabase() {
  const base = useClientDatabase();
  const { state } = base;
  const inAMonth = () => shiftDate(todayJakarta(), { days: 30 });

  async function addDraft(
    { draft = readyDraft(), validUntil = inAMonth(), lead }: { draft?: ProposalDraft; validUntil?: IsoDate | null; lead?: LeadRecord } = {},
  ): Promise<{ proposal: ProposalRecord; lead: LeadRecord }> {
    const its = lead ?? (await base.addLead());
    const input = { clientId: its.clientId, leadId: its.id, draft, validUntil };
    return { lead: its, proposal: await done(saveProposal(input, state.actor, op())) };
  }

  return {
    ...base,
    addDraft,
    async addSent(options: Parameters<typeof addDraft>[0] = {}): Promise<SentProposal> {
      const { proposal, lead } = await addDraft(options);
      const sent = await done(sendProposal(proposal.id, proposal.revision, state.actor, op()));
      return { ...sent, rawToken: sent.rawToken!, lead };
    },
    /** What someone who opened the proposal at this revision sends when they save another title. */
    edit: (proposal: ProposalRecord, title = 'Judul baru', actor = state.actor) =>
      saveProposal(
        {
          id: proposal.id,
          clientId: proposal.clientId,
          leadId: proposal.leadId,
          draft: { ...proposal.draftJson, title },
          validUntil: proposal.validUntil,
          expectedRevision: proposal.revision,
        },
        actor,
        op(),
      ),
    async proposalNow(id: string): Promise<ProposalRecord> {
      const [row] = await getPostgresDb().select().from(proposals).where(eq(proposals.id, id));
      return row!;
    },
    /** Finishes the projects of a client, because it cannot be anonymized while one runs. */
    async endProjects(clientId: string): Promise<void> {
      const open = await getPostgresDb()
        .select()
        .from(clientProjects)
        .where(and(eq(clientProjects.clientId, clientId), inArray(clientProjects.status, ['berjalan', 'jeda'])));
      for (const { id, revision } of open) {
        await done(closeAnyway(id, revision, state.actor));
      }
    },
    /** A link of another kind, without the report itself. */
    addReportLink: (clientId: string) =>
      getPostgresDb().transaction((tx) =>
        createReviewLink(tx, {
          kind: 'report',
          targetId: crypto.randomUUID(),
          clientId,
          locale: 'id',
          snapshot: { title: 'Laporan Rahasia' },
          expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000),
          actor: state.actor,
        }),
      ),
  };
}
