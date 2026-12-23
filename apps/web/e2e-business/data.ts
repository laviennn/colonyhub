import crypto from 'node:crypto';
import type {
  AccessRecordInput,
  BusinessProfileInput,
  ClientInput,
  ProposalDraft,
  ProposalInput,
  QuickLeadInput,
  RenewalInput,
  ReviewDecision,
} from '@colonyhub/content/business';
import { MAIN_ITEM, shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  businessProfile,
  cancelProject,
  createPortfolioFromProject,
  createProject,
  createQuickLead,
  getBusinessProfile,
  getClient,
  getLead,
  getPostgresDb,
  getProposal,
  getRenewal,
  hasPublishedWork,
  listClients,
  listLeads,
  listProjectBoard,
  listProposals,
  listRenewals,
  publishPortfolio,
  registerFile,
  revokeReviewLink,
  saveAccessRecord,
  saveBusinessProfile,
  saveClient,
  savePortfolio,
  saveProposal,
  saveRenewal,
  sendProposal,
  submitReviewDecisions,
  updateLead,
  type Actor,
  type LeadRecord,
  type MutationResult,
  type ProposalRecord,
} from '@colonyhub/db';
import { accountOf, type Role } from './roles';
import { WEB_URL } from './settings';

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

  /** A running project of a new client. */
  async addProject(clientId?: string) {
    const client = clientId ? { id: clientId, name: '' } : await data.addClient();
    const input = { clientId: client.id, name: uniqueName('Website'), model: 'seed' as const, units: ['creative' as const], startOn: todayJakarta() };
    const project = await done(createProject(input, actorOf('superadmin'), newOperation()));
    return { ...project, clientName: client.name };
  },
  cancelProject: ({ id, revision }: { id: string; revision: number }) =>
    done(cancelProject(id, { reason: 'Uji', confirmOpenItems: { deliverables: 0, milestones: 0 } }, revision, actorOf('superadmin'), newOperation())),

  /** A portfolio page with every field filled in. Its image has a row, but no object in the store. */
  async addWork({ id: projectId }: { id: string }, title: string) {
    const actor = actorOf('superadmin');
    const { id, slug } = await done(createPortfolioFromProject(projectId, actor, newOperation()));
    const file = { operationId: newOperation(), store: 'public', originalName: 'contoh.jpg', contentType: 'image/jpeg', byteSize: 1, sha256: 'x' } as const;
    const { id: fileId } = await done(registerFile(file, actor));
    const text = { title, summary: 'Contoh', challenge: 'Contoh', approach: 'Contoh', execution: 'Contoh', outcomes: [] };
    const heroImage = { fileId, width: 1600, height: 900, alt: { en: 'Sample', id: 'Contoh' } };
    const input = {
      slug, clientName: null, year: 2026, serviceSlugs: ['creative' as const], heroImage, gallery: [],
      body: { en: text, id: text }, permissionNote: 'Izin contoh untuk pengujian',
    };
    return done(savePortfolio(id, input, 1, actor, newOperation(), { sources: { [fileId]: `${WEB_URL}/icon.svg` } }));
  },
  async addPublishedWork(project: { id: string }, title: string) {
    const { id, revision } = await data.addWork(project, title);
    return done(publishPortfolio(id, revision, actorOf('superadmin'), newOperation()));
  },
  hasPublishedWork,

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
