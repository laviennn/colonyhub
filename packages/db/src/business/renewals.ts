import { and, asc, eq, isNull, lt } from 'drizzle-orm';
import type { IsoDate, RenewalInput } from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { changedFields, conflict, invalid, lockEditableClient, NOT_FOUND, storedId } from './client-lock';
import type { RenewalRecord } from './clients';
import { isUsableFilter, LIST_LIMIT, limitedList, type LimitedList } from './lists';
import {
  getBusinessDb,
  runMutation,
  writeAudit,
  type Actor,
  type BusinessTx,
  type MutationFailure,
  type MutationResult,
} from './runtime';
import { clients, renewals } from './schema';

/** Without a client the renewal belongs to colonyhub itself. */
export type RenewalListItem = RenewalRecord & { clientName: string | null };

/** Active ones first, then by date. `before` leaves out that date itself. */
export async function listRenewals(
  filter: { clientId?: string; before?: IsoDate } = {},
): Promise<LimitedList<RenewalListItem>> {
  const { clientId, before } = filter;
  if (!isUsableFilter({ ids: [clientId], dates: [before] })) return limitedList<RenewalListItem>([]);
  const rows = await getBusinessDb()
    .select({ renewal: renewals, clientName: clients.name })
    .from(renewals)
    .leftJoin(clients, eq(clients.id, renewals.clientId))
    .where(
      and(
        isNull(clients.anonymizedAt),
        clientId ? eq(renewals.clientId, clientId) : undefined,
        before ? lt(renewals.expiresOn, before) : undefined,
      ),
    )
    .orderBy(asc(renewals.status), asc(renewals.expiresOn), asc(renewals.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows.map(({ renewal, clientName }) => ({ ...renewal, clientName })));
}

/** Null for a renewal of an anonymized client too, as in the list. */
export async function getRenewal(id: string): Promise<RenewalListItem | null> {
  if (!isUuid(id)) return null;
  const [found] = await getBusinessDb()
    .select({ renewal: renewals, clientName: clients.name })
    .from(renewals)
    .leftJoin(clients, eq(clients.id, renewals.clientId))
    .where(and(eq(renewals.id, id), isNull(clients.anonymizedAt)));
  return found ? { ...found.renewal, clientName: found.clientName } : null;
}

async function findRenewal(tx: Pick<BusinessTx, 'select'>, id: string): Promise<RenewalRecord | null> {
  const [renewal] = await tx.select().from(renewals).where(eq(renewals.id, id));
  return renewal ?? null;
}

/**
 * Locks the client of the renewal, the client it moves to, then the renewal. If someone moved it to
 * another client in between, the wrong client is locked, so that counts as a conflict.
 */
async function lockEditableRenewal(
  tx: BusinessTx,
  id: string,
  expectedRevision: number | undefined,
  nextClientId?: string | null,
): Promise<RenewalRecord | MutationFailure> {
  const found = isUuid(id) ? await findRenewal(tx, id) : null;
  if (!found) return NOT_FOUND;
  const clientIds = new Set([found.clientId, nextClientId].filter((clientId) => clientId != null));
  for (const clientId of [...clientIds].sort()) {
    const client = await lockEditableClient(tx, clientId);
    if ('ok' in client) return client;
  }
  const [renewal] = await tx.select().from(renewals).where(eq(renewals.id, id)).for('no key update');
  if (!renewal) return NOT_FOUND;
  const isCurrent = renewal.revision === expectedRevision && renewal.clientId === found.clientId;
  return isCurrent ? renewal : conflict(renewal.revision);
}

/** Without `id` this creates a renewal. With `id` a field that is left out keeps what is stored. */
export async function saveRenewal(
  input: RenewalInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<RenewalRecord>> {
  const { id, expectedRevision } = input;
  const clientId = storedId(input.clientId);
  const values = {
    clientId,
    kind: input.kind,
    name: input.name,
    vendor: input.vendor,
    expiresOn: input.expiresOn,
    cost: input.cost,
    payer: input.payer,
    autoRenew: input.autoRenew,
    remindDays: input.remindDays,
    status: input.status,
  };
  return runMutation({
    actor,
    operationId,
    kind: 'renewal.save',
    input,
    run: async (tx) => {
      if (id === undefined) {
        const client = clientId === null ? null : await lockEditableClient(tx, clientId);
        if (client && 'ok' in client) return client;
        const [created] = await tx.insert(renewals).values(values).returning({ id: renewals.id });
        await writeAudit(tx, { actor, action: 'renewal.create', entityType: 'renewal', entityId: created!.id });
        return { entityId: created!.id };
      }
      const stored = await lockEditableRenewal(tx, id, expectedRevision, clientId);
      if ('ok' in stored) return stored;
      await tx
        .update(renewals)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(renewals.id, stored.id));
      await writeAudit(tx, {
        actor,
        action: 'renewal.update',
        entityType: 'renewal',
        entityId: stored.id,
        fields: changedFields(stored, values),
      });
      return { entityId: stored.id };
    },
    load: findRenewal,
  });
}

export async function extendRenewal(
  id: string,
  newExpiresOn: IsoDate,
  expectedRevision: number,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<RenewalRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'renewal.extend',
    input: { id, newExpiresOn, expectedRevision },
    run: async (tx) => {
      const stored = await lockEditableRenewal(tx, id, expectedRevision);
      if ('ok' in stored) return stored;
      if (newExpiresOn <= stored.expiresOn) {
        return invalid('not_later', 'Tanggal baru harus lebih lambat dari tanggal lama.');
      }
      await tx
        .update(renewals)
        .set({ expiresOn: newExpiresOn, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(renewals.id, stored.id));
      await writeAudit(tx, {
        actor,
        action: 'renewal.extend',
        entityType: 'renewal',
        entityId: stored.id,
        // The old date has no other place to be kept, and it says nothing about a person.
        fields: ['expiresOn', `expiresOn.old:${stored.expiresOn}`],
      });
      return { entityId: stored.id };
    },
    load: findRenewal,
  });
}
