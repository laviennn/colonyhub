import { eq, sql } from 'drizzle-orm';
import {
  bankAccountChanges,
  type BankAccount,
  type BusinessProfile,
  type BusinessProfileInput,
} from '@colonyhub/content/business';
import { changedFields, conflict, invalid } from './client-lock';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import { businessProfile, documentCounters } from './schema';

/** Stands for the one profile where a record needs a uuid: in the operations and in the audit. */
export const BUSINESS_PROFILE_ENTITY_ID = '00000000-0000-4000-8000-000000000001';

const theProfile = eq(businessProfile.id, 1);

/** What the first save is compared with. */
const EMPTY: BusinessProfileInput = {
  legalName: '',
  address: '',
  email: '',
  phone: '',
  taxId: null,
  bankAccounts: [],
  documentFooter: { id: '', en: '' },
};

const UNCONFIRMED = invalid(
  'bank_change_unconfirmed',
  'The bank accounts have changed and are not confirmed yet. Check the changes, then save again.',
);

/** Postgres gives the keys inside jsonb in an order of its own, so they are put in ours to compare. */
function toProfile(row: typeof businessProfile.$inferSelect): BusinessProfile {
  const { legalName, address, email, phone, taxId, bankAccounts, documentFooter, revision } = row;
  return {
    legalName,
    address,
    email,
    phone,
    taxId,
    bankAccounts: bankAccounts.map(({ bank, number, holder }) => ({ bank, number, holder })),
    documentFooter: { id: documentFooter.id, en: documentFooter.en },
    revision,
  };
}

async function findProfile(tx: Pick<BusinessTx, 'select'>): Promise<BusinessProfile | null> {
  const [row] = await tx.select().from(businessProfile).where(theProfile);
  return row ? toProfile(row) : null;
}

/**
 * Null until someone saves it for the first time. It holds the bank accounts, so on a screen only a
 * superadmin may see it. Documents read it on the server and print what they need.
 */
export async function getBusinessProfile(): Promise<BusinessProfile | null> {
  return findProfile(getBusinessDb());
}

/**
 * Replaces the whole profile. The first save expects revision 0; when two people make it at the same
 * moment, one gets a conflict instead of losing what the other entered.
 *
 * Clients pay to these bank accounts, so other accounts than the stored ones are refused with
 * `bank_change_unconfirmed` until someone has confirmed the change.
 */
export async function saveBusinessProfile(
  input: BusinessProfileInput,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
  { confirmBankChange = false }: { confirmBankChange?: boolean } = {},
): Promise<MutationResult<BusinessProfile>> {
  const values: BusinessProfileInput = {
    legalName: input.legalName,
    address: input.address,
    email: input.email,
    phone: input.phone,
    taxId: input.taxId,
    bankAccounts: input.bankAccounts.map(({ bank, number, holder }) => ({ bank, number, holder })),
    documentFooter: { id: input.documentFooter.id, en: input.documentFooter.en },
  };
  const audit = { actor, entityType: 'business_profile', entityId: BUSINESS_PROFILE_ENTITY_ID };
  const lockProfile = async (tx: BusinessTx) => {
    const [row] = await tx.select().from(businessProfile).where(theProfile).for('update');
    return row ? toProfile(row) : null;
  };
  const mayStoreAccounts = (current: readonly BankAccount[]) =>
    confirmBankChange || bankAccountChanges(current, values.bankAccounts).length === 0;
  return runMutation({
    actor,
    operationId,
    kind: 'business_profile.save',
    input: { values, expectedRevision, confirmBankChange },
    run: async (tx) => {
      let stored = await lockProfile(tx);
      if (!stored) {
        if (expectedRevision !== 0) return conflict(0);
        if (!mayStoreAccounts([])) return UNCONFIRMED;
        // Waits for another first save, and makes nothing when that one has committed.
        const [created] = await tx
          .insert(businessProfile)
          .values(values)
          .onConflictDoNothing({ target: businessProfile.id })
          .returning({ id: businessProfile.id });
        if (created) {
          await writeAudit(tx, { ...audit, action: 'business_profile.create', fields: changedFields(EMPTY, values) });
          return { entityId: BUSINESS_PROFILE_ENTITY_ID };
        }
        stored = (await lockProfile(tx))!;
      }
      if (stored.revision !== expectedRevision) return conflict(stored.revision);
      if (!mayStoreAccounts(stored.bankAccounts)) return UNCONFIRMED;
      await tx
        .update(businessProfile)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(theProfile);
      // Names only: the audit must not become a second place that holds account numbers.
      await writeAudit(tx, { ...audit, action: 'business_profile.update', fields: changedFields(stored, values) });
      return { entityId: BUSINESS_PROFILE_ENTITY_ID };
    },
    load: findProfile,
  });
}

/**
 * The next number of a proposal or an invoice, such as `PRO-2027-0001`. Call it inside the transaction
 * that stores the document, and as late as possible: until that one ends, every other document of the
 * same kind and year waits here. A rollback gives the number back, so there are no gaps.
 *
 * The caller chooses the year, because it belongs to the date on the document in Jakarta.
 */
export async function nextDocumentNumber(tx: BusinessTx, kind: 'PRO' | 'INV', year: number): Promise<string> {
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new RangeError('Expected a year from 2000 to 2100.');
  const [counter] = await tx
    .insert(documentCounters)
    .values({ kind, year, lastNo: 1 })
    .onConflictDoUpdate({
      target: [documentCounters.kind, documentCounters.year],
      set: { lastNo: sql`${documentCounters.lastNo} + 1`, updatedAt: new Date() },
    })
    .returning({ lastNo: documentCounters.lastNo });
  return `${kind}-${year}-${String(counter!.lastNo).padStart(4, '0')}`;
}
