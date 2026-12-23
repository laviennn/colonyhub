import crypto from 'node:crypto';
import type {
  AccessRecordInput,
  BusinessProfileInput,
  CampaignInput,
  ClientInput,
  DeliverableInput,
  ExpenseInput,
  InvoiceDraftInput,
  InvoiceLineInput,
  MilestoneInput,
  ProjectInput,
  ContentItemInput,
  KolInput,
  PlacementInput,
  ProposalDraft,
  ProposalInput,
  QuickLeadInput,
  RenewalInput,
  ReviewDecision,
  TeamMemberInput,
} from '@colonyhub/content/business';
import { MAIN_ITEM, periodOf, shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  businessProfile,
  cancelProject,
  createPortfolioFromProject,
  createProject,
  createQuickLead,
  getBusinessProfile,
  getCampaign,
  getClient,
  getInvoice,
  getContentItem,
  getExpense,
  getFinanceSummary,
  getKol,
  getLead,
  getPostgresDb,
  getProject,
  getProposal,
  getRenewal,
  issueInvoice,
  hasPublishedWork,
  listClients,
  listLeads,
  listProjectBoard,
  listProposals,
  listRenewals,
  recordPayment,
  requestContentReview,
  publishPortfolio,
  registerFile,
  revokeReviewLink,
  saveAccessRecord,
  saveBusinessProfile,
  saveCampaign,
  saveClient,
  saveDeliverable,
  saveExpense,
  saveInvoiceDraft,
  saveMilestone,
  saveContentItem,
  saveKol,
  savePlacement,
  savePortfolio,
  saveProposal,
  saveRenewal,
  saveTeamMember,
  sendProposal,
  submitReviewDecisions,
  teamLoad,
  updateLead,
  voidPayment,
  voidExpense,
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
/** The heading of `proposalDraft`. An id has to be unique within one draft only. */
const FIRST_HEADING = '33333333-3333-4333-8333-333333333333';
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
    headings: [{ id: FIRST_HEADING, title: 'Desain', unit: 'creative' }],
    scope: [{ id: newOperation(), headingId: FIRST_HEADING, text: 'Desain halaman utama' }],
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
    void (await getPostgresDb().$client.query(`UPDATE review_links SET expires_at = now() - interval '1 second' WHERE id = $1`, [linkId])),
  async revokeLink(linkId: string) {
    const result = await revokeReviewLink(linkId, 'manual', actorOf('superadmin'));
    if (!result.ok) throw new Error(`Refused: ${JSON.stringify(result)}`);
  },

  /** The tables in which this text is anywhere, also inside JSON. */
  async tablesWith(text: string): Promise<string[]> {
    const pool = getPostgresDb().$client;
    const { rows: tables } = await pool.query<{ name: string }>(`
      SELECT quote_ident(table_name) AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`);
    const found: string[] = [];
    for (const { name } of tables) {
      const { rows } = await pool.query(`SELECT 1 FROM ${name} AS row WHERE strpos(row::text, $1) > 0 LIMIT 1`, [text]);
      if (rows.length > 0) found.push(name);
    }
    return found;
  },

  /** Lets the server fail when it makes the project of this name. Gives the way to undo that. */
  async failProject(name: string): Promise<() => Promise<void>> {
    const pool = getPostgresDb().$client;
    const trigger = `fail_${crypto.randomBytes(4).toString('hex')}`;
    await pool.query(`
      CREATE FUNCTION ${trigger}() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'rahasia internal'; END $$;
      CREATE TRIGGER ${trigger} BEFORE INSERT ON client_projects FOR EACH ROW
        WHEN (NEW.name = '${name}') EXECUTE FUNCTION ${trigger}();`);
    return async () => void (await pool.query(`DROP FUNCTION IF EXISTS ${trigger}() CASCADE`));
  },
  projectsNamed: async (name: string) => (await listProjectBoard()).items.filter((project) => project.name === name),

  /** Made by hand, for a new client unless one is given: its id alone, or with other fields. */
  async addProject(given: string | Partial<ProjectInput> = {}) {
    const overrides = typeof given === 'string' ? { clientId: given } : given;
    const client = overrides.clientId ? { id: overrides.clientId, name: '' } : await data.addClient();
    const input = { name: uniqueName('Proyek'), model: 'seed' as const, units: ['creative' as const], startOn: todayJakarta() };
    const project = await done(createProject({ ...input, ...overrides, clientId: client.id }, actorOf('superadmin'), newOperation()));
    return { ...project, clientName: client.name };
  },
  addDeliverable: (projectId: string, overrides: Partial<DeliverableInput> = {}) =>
    done(
      saveDeliverable({ projectId, unit: 'creative', title: uniqueName('Logo'), ...overrides }, actorOf('superadmin'), newOperation()),
    ),
  addMilestone: (projectId: string, overrides: Partial<MilestoneInput> = {}) =>
    done(
      saveMilestone(
        { projectId, title: uniqueName('Termin'), ...overrides },
        { canSeeMoney: true },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),

  invoiceLine: (unitPrice: number, overrides: Partial<InvoiceLineInput> = {}): InvoiceLineInput => ({
    kind: 'jasa',
    unit: 'creative',
    description: 'Pekerjaan',
    quantity: 1,
    unitPrice,
    discount: 0,
    ...overrides,
  }),
  /** A draft, for a new client unless `clientId` is given. */
  async addInvoice(overrides: Partial<InvoiceDraftInput> = {}) {
    const clientId = overrides.clientId ?? (await data.addClient()).id;
    const input = { lines: [data.invoiceLine(1_000_000)], ...overrides, clientId };
    return done(saveInvoiceDraft(input, actorOf('superadmin'), newOperation()));
  },
  /** Needs `fillProfile` first, as an invoice says where to pay. */
  async addIssued(overrides: Partial<InvoiceDraftInput> = {}, issueOn = todayJakarta(), dueOn = issueOn) {
    const { id, revision } = await data.addInvoice(overrides);
    return done(issueInvoice(id, { issueOn, dueOn }, revision, actorOf('superadmin'), newOperation()));
  },
  addPayment: (invoiceId: string, receivedOn: string, cashAmount: number, withheldAmount = 0) =>
    done(
      recordPayment(
        { invoiceId, receivedOn, cashAmount, withheldAmount, method: 'transfer' },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),
  addExpense: (overrides: Partial<ExpenseInput> = {}) =>
    done(
      saveExpense(
        { spentOn: todayJakarta(), categoryKey: 'tools', amount: 100_000, description: uniqueName('Langganan'), fund: 'bisnis', ...overrides },
        actorOf('superadmin'),
        newOperation(),
      ),
    ),

  /** The reference data F1 of the data contract, in January and February of `year` instead of 2027. */
  async addF1(year: number) {
    const on = (day: string) => `${year}-${day}`;
    const { invoiceLine: line } = data;
    const billed = async (source: QuickLeadInput['source'], issueOn: string, dueOn: string, lines: InvoiceLineInput[]) => {
      const { id: leadId, clientId } = await data.addLead({ source });
      return data.addIssued({ clientId, leadId, lines }, on(issueOn), on(dueOn));
    };
    const first = await billed('referensi', '01-05', '01-19', [line(6_000_000), line(4_000_000, { unit: 'web-development' })]);
    const second = await billed('instagram', '01-20', '02-03', [
      line(5_000_000, { unit: 'growth' }),
      line(3_000_000, { kind: 'titipan', unit: null, description: 'Budget iklan' }),
    ]);
    const third = await billed('artikel', '02-01', '02-15', [line(10_000_000, { unit: 'strategy' })]);
    await data.addPayment(first.id, on('01-10'), 10_000_000);
    await data.addPayment(second.id, on('02-02'), 4_000_000);
    await data.addPayment(third.id, on('02-15'), 9_800_000, 200_000);
    await data.addExpense({ spentOn: on('01-12'), categoryKey: 'freelancer', amount: 2_000_000 });
    await data.addExpense({ spentOn: on('02-05'), amount: 500_000 });
    await data.addExpense({ spentOn: on('02-10'), categoryKey: 'iklan', amount: 1_000_000, fund: 'titipan', clientId: second.clientId });
    // What must not count.
    await data.addInvoice({ clientId: first.clientId, lines: [line(99_000_000)] });
    const mistake = await data.addPayment(second.id, on('02-03'), 1_000_000);
    await done(voidPayment(mistake.id, 'Salah catat', actorOf('superadmin'), newOperation()));
    return { first, second, third };
  },
  invoice: getInvoice,
  addMember: (overrides: Partial<TeamMemberInput> = {}) =>
    done(
      saveTeamMember({ name: uniqueName('Rina'), kind: 'tim', units: ['creative'], ...overrides }, actorOf('superadmin'), newOperation()),
    ),
  project: getProject,
  member: async (id: string) => (await teamLoad(todayJakarta(), { memberId: id })).items[0]!.member,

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
