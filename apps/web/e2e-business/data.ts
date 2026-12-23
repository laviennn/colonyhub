import crypto from 'node:crypto';
import type { AccessRecordInput, BusinessProfileInput, ClientInput, QuickLeadInput, RenewalInput } from '@colonyhub/content/business';
import { shiftDate, todayJakarta } from '@colonyhub/content/business';
import {
  businessProfile,
  createQuickLead,
  getBusinessProfile,
  getClient,
  getLead,
  getPostgresDb,
  getRenewal,
  listClients,
  listLeads,
  listRenewals,
  saveAccessRecord,
  saveBusinessProfile,
  saveClient,
  saveRenewal,
  updateLead,
  type Actor,
  type LeadRecord,
  type MutationResult,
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
  profile: getBusinessProfile,
};

export type Data = typeof data;
