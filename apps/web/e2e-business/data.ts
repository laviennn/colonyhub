import crypto from 'node:crypto';
import type {
  AccessRecordInput,
  BusinessProfileInput,
  CampaignInput,
  ClientInput,
  ContentItemInput,
  KolInput,
  PlacementInput,
  ProposalDraft,
  ProposalInput,
  QuickLeadInput,
  RenewalInput,
  ReviewDecision,
} from '@colonyhub/content/business';
import { MAIN_ITEM, periodOf, shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  businessProfile,
  createQuickLead,
  getBusinessProfile,
  getCampaign,
  getClient,
  getContentItem,
  getExpense,
  getFinanceSummary,
  getKol,
  getLead,
  getPostgresDb,
  getProposal,
  getRenewal,
  listClients,
  listLeads,
  listProjectBoard,
  listProposals,
  listRenewals,
  requestContentReview,
  revokeReviewLink,
  saveAccessRecord,
  saveBusinessProfile,
  saveCampaign,
  saveClient,
  saveContentItem,
  saveKol,
  savePlacement,
  saveProposal,
  saveRenewal,
  sendProposal,
  submitReviewDecisions,
  updateLead,
  voidExpense,
  type Actor,
  type LeadRecord,
  type MutationResult,
  type ProposalRecord,
} from '@colonyhub/db';
import { accountOf, type Role } from './roles';

/**
 * Fictional records, written by the functions of the app itself. Quicker than the API, and they do not
 * count for the 60 changes a minute that one account may make. A new phase adds its records here.
 */
const newOperation = () => crypto.randomUUID();

export function actorOf(role: Role): Actor {
  const { userId, email } = accountOf(role);
  return { userId, label: email, correlationId: newOperation() };
}

/** The value of a change that has to succeed. */
export async function done<T>(result: Promise<MutationResult<T>>): Promise<T> {
  const settled = await result;
  if (!settled.ok) throw new Error(`Refused: ${JSON.stringify(settled)}`);
  return settled.value;
}

/** No reset between tests, so every record gets a name that no other test has. */
export const uniqueName = (name = 'PT Contoh') => `${name} ${crypto.randomBytes(3).toString('hex')}`;

/** A number of its own, or the quick form would offer the client of another test. */
export const uniqueWhatsapp = () => `0812${crypto.randomInt(10_000_000, 99_999_999)}`;

export const data = {
  /** What the quick form sends. */
  quickLead: (overrides: Partial<QuickLeadInput> = {}): QuickLeadInput => ({
    clientName: uniqueName(),
    contact: uniqueWhatsapp(),
    source: 'instagram',
    units: ['web-development'],
    need: 'Website perusahaan',
    nextActionOn: shiftDate(todayJakarta(), { days: 1 }),
    ...overrides,
  }),

  /** A lead with its new client, or one more lead for `clientId`. */
  async addLead(overrides: Partial<QuickLeadInput> = {}): Promise<LeadRecord & { clientName: string }> {
    const input = data.quickLead(overrides);
    const lead = await done(createQuickLead(input, actorOf('superadmin'), newOperation()));
    return { ...lead, clientName: input.clientName };
  },

  addClient: (overrides: Partial<ClientInput> = {}) =>
    done(
      saveClient(
        { name: uniqueName(), kind: 'perusahaan', firstSource: 'referensi', ...overrides },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),

  addRenewal: (overrides: Partial<RenewalInput> = {}) =>
    done(
      saveRenewal(
        {
          clientId: null,
          kind: 'domain',
          name: `${uniqueName('contoh')}.test`.replaceAll(' ', '-'),
          expiresOn: shiftDate(todayJakarta(), { days: 20 }),
          payer: 'klien',
          ...overrides,
        },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),

  addAccess: (clientId: string, overrides: Partial<AccessRecordInput> = {}) =>
    done(
      saveAccessRecord(
        { clientId, serviceName: 'Hosting', holderName: 'Budi Contoh', grantedOn: todayJakarta(), ...overrides },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),

  /** Complete, so it can be sent as it is. */
  proposalDraft: (overrides: Partial<ProposalDraft> = {}): ProposalDraft => ({
    title: uniqueName('Website'),
    model: 'seed',
    locale: 'id',
    units: ['creative'],
    summary: 'Website baru untuk PT Contoh.',
    scope: [{ id: newOperation(), unit: 'creative', text: 'Desain halaman utama' }],
    exclusions: [{ id: newOperation(), text: 'Foto produk' }],
    lines: [
      {
        id: newOperation(),
        unit: 'creative',
        kind: 'jasa',
        billing: 'sekali',
        description: 'Desain website',
        amount: 10_000_000,
      },
    ],
    milestones: [],
    installments: [{ id: newOperation(), label: 'Lunas', amount: 10_000_000, milestoneId: null, dueOn: null }],
    monthly: null,
    assumptions: '',
    ...overrides,
  }),

  /** A draft, for a new client unless `clientId` is given. */
  async addProposal({ draft, ...overrides }: Partial<Omit<ProposalInput, 'draft'>> & { draft?: Partial<ProposalDraft> } = {}) {
    return done(
      saveProposal(
        {
          clientId: overrides.clientId ?? (await data.addClient()).id,
          leadId: null,
          validUntil: shiftDate(todayJakarta(), { days: 14 }),
          ...overrides,
          draft: data.proposalDraft(draft),
        },
        actorOf('superadmin'),
        newOperation(),
      ),
    );
  },

  /** Sends a draft and gives the token, as only the first answer of the server does. */
  async sendProposal({ id, revision }: Pick<ProposalRecord, 'id' | 'revision'>) {
    const { linkId, rawToken } = await done(sendProposal(id, revision, actorOf('superadmin'), newOperation()));
    return { linkId, rawToken: rawToken! };
  },

  /** What a client answers on the review page. */
  async answer(rawToken: string, decision: ReviewDecision, note: string | null = null, name = 'Budi Contoh') {
    const decisions = [{ itemRef: MAIN_ITEM, decision, note, payload: null }];
    const answer = await submitReviewDecisions({ rawToken, name, decisions });
    if (!answer.ok) throw new Error(`Refused: ${JSON.stringify(answer)}`);
  },

  /** Ready to be sent to the client. */
  addContent: (clientId: string, overrides: Partial<ContentItemInput> = {}) =>
    done(
      saveContentItem(
        {
          clientId,
          channel: 'instagram',
          format: 'reels',
          title: uniqueName('Konten'),
          caption: 'Lihat bagaimana produk ini dibuat.',
          status: 'dikerjakan',
          plannedOn: todayJakarta(),
          ...overrides,
        },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),
  async changeContent(id: string, change: Partial<ContentItemInput>) {
    const { revision, clientId, channel, format, title } = (await getContentItem(id))!;
    const input = { id, expectedRevision: revision, clientId, channel, format, title, ...change };
    return done(saveContentItem(input, actorOf('contentEdit'), newOperation()));
  },
  async sendContent(clientId: string, itemIds: string[]) {
    const { linkId, rawToken } = await done(requestContentReview({ clientId, itemIds }, actorOf('superadmin'), newOperation()));
    return { linkId, rawToken: rawToken! };
  },
  content: getContentItem,

  addKol: (overrides: Partial<KolInput> = {}) =>
    done(
      saveKol(
        {
          name: uniqueName('Kreator'),
          platforms: [
            { platform: 'instagram', handle: uniqueName('kreator').replaceAll(' ', '.'), followers: 12_400, followersAsOf: '2026-12-01' },
          ],
          niches: ['kuliner'],
          ...overrides,
        },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),
  async addCampaign(overrides: Partial<CampaignInput> = {}) {
    const input = { clientId: overrides.clientId ?? (await data.addClient()).id, name: uniqueName('Kampanye'), fund: 'bisnis' as const };
    return done(saveCampaign({ ...input, ...overrides }, actorOf('superadmin'), newOperation()));
  },
  addPlacement: (campaignId: string, kolId: string, overrides: Partial<PlacementInput> = {}) =>
    done(savePlacement({ campaignId, kolId, deliverable: '1 Reels', ...overrides }, actorOf('superadmin'), newOperation())),
  kol: getKol,
  campaign: getCampaign,
  /** What Finance shows for this month. */
  async financeNow() {
    const today = todayJakarta();
    const { expense, net, passthrough } = await getFinanceSummary(periodOf(today), today);
    return { expense: expense.current, net: net.current, passthrough: passthrough?.balance ?? 0 };
  },
  async voidExpense(id: string) {
    const { revision } = (await getExpense(id))!;
    return done(voidExpense(id, 'Salah catat', revision, actorOf('superadmin'), newOperation()));
  },

  /** Lets the last day of a link pass. */
  expireLink: async (linkId: string) =>
    void (await getPostgresDb().$client`UPDATE review_links SET expires_at = now() - interval '1 second' WHERE id = ${linkId}`),
  async revokeLink(linkId: string) {
    const result = await revokeReviewLink(linkId, 'manual', actorOf('superadmin'));
    if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result)}`);
  },

  /** The tables in which this text is anywhere, also inside JSON. */
  async tablesWith(text: string): Promise<string[]> {
    const sql = getPostgresDb().$client;
    const tables = await sql<{ name: string }[]>`
      SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`;
    const found: string[] = [];
    for (const { name } of tables) {
      const rows = await sql`SELECT 1 FROM ${sql(name)} AS row WHERE strpos(row::text, ${text}) > 0 LIMIT 1`;
      if (rows.length > 0) found.push(name);
    }
    return found;
  },

  /** Lets the server fail when it makes the project of this name. Gives the way to undo that. */
  async failProject(name: string): Promise<() => Promise<void>> {
    const sql = getPostgresDb().$client;
    const trigger = `fail_${crypto.randomBytes(4).toString('hex')}`;
    await sql.unsafe(`
      CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rahasia internal'; END $$;
      CREATE TRIGGER ${trigger} BEFORE INSERT ON client_projects FOR EACH ROW
        WHEN (NEW.name = '${name}') EXECUTE FUNCTION ${trigger}();`);
    return async () => void (await sql.unsafe(`DROP FUNCTION IF EXISTS ${trigger}() CASCADE`));
  },
  projectsNamed: async (name: string) => (await listProjectBoard()).items.filter((project) => project.name === name),

  /** Changes a proposal the way a colleague would while a test has it open. */
  async changeProposal(id: string, change: Partial<ProposalDraft>) {
    const { clientId, leadId, validUntil, draftJson, revision } = (await getProposal(id))!.proposal;
    const input = { id, clientId, leadId, validUntil, expectedRevision: revision, draft: { ...draftJson, ...change } };
    return done(saveProposal(input, actorOf('proposalsCreate'), newOperation()));
  },

  /** There is one profile, so a test starts by emptying it or by filling it. */
  clearProfile: async () => void (await getPostgresDb().delete(businessProfile)),
  fillProfile: async (overrides: Partial<BusinessProfileInput> = {}) => {
    const input: BusinessProfileInput = {
      legalName: 'PT Contoh Satu',
      address: 'Jalan Contoh 1, Jakarta',
      email: 'tagihan@contoh.test',
      phone: '021 555 0100',
      taxId: null,
      bankAccounts: [{ bank: 'Bank Contoh', number: '1234567890', holder: 'PT Contoh Satu' }],
      documentFooter: { id: '', en: '' },
      ...overrides,
    };
    const revision = (await getBusinessProfile())?.revision ?? 0;
    return done(saveBusinessProfile(input, revision, actorOf('superadmin'), newOperation(), { confirmBankChange: true }));
  },

  /** Changes a lead the way a colleague would while a test has it open. */
  changeLead: async (id: string, patch: Parameters<typeof updateLead>[1]) =>
    done(updateLead(id, patch, (await getLead(id))!.revision, actorOf('clientsEdit'), newOperation())),

  leadsNamed: async (q: string) => (await listLeads({ q })).items,
  /** How many clients, leads and renewals there are, to see that a refused change stored nothing. */
  counts: async () => {
    const lists = await Promise.all([listClients(), listLeads(), listRenewals()]);
    return lists.map(({ items }) => items.length);
  },
  lead: getLead,
  client: getClient,
  renewal: getRenewal,
  proposal: getProposal,
  proposalsNamed: async (q: string) => (await listProposals({ q })).items,
  profile: getBusinessProfile,
};

export type Data = typeof data;
