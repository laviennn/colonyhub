import { and, asc, count, desc, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import {
  todayJakarta,
  type AccessRecordInput,
  type ClientInput,
  type ClientStage,
  type ContactInput,
  type IsoDate,
} from '@colonyhub/content/business';
import { isUuid } from '../repository';
import {
  changedFields,
  conflict,
  inactiveProspect,
  invalid,
  lockEditableClient,
  NOT_FOUND,
  recordClientActivity,
  refuseOwner,
  storedId,
  type ClientRecord,
} from './client-lock';
import { isUsableFilter, LIST_LIMIT, limitedList, matchesClient, matchesText, type LimitedList } from './lists';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import { clientAccessRecords, clientContacts, clients, leadActivities, leads, renewals } from './schema';

export type { ClientRecord } from './client-lock';
export type ContactRecord = typeof clientContacts.$inferSelect;
export type AccessRecord = typeof clientAccessRecords.$inferSelect;
export type LeadRecord = typeof leads.$inferSelect;
export type LeadActivityRecord = typeof leadActivities.$inferSelect;
/** `cost` follows the permissions of `clients`, so a route returns the record as it is. */
export type RenewalRecord = typeof renewals.$inferSelect;

export type ClientListItem = Pick<
  ClientRecord,
  'id' | 'name' | 'kind' | 'stage' | 'industry' | 'firstSource' | 'ownerId' | 'lastActivityOn' | 'revision'
> & {
  primaryContact: Pick<ContactRecord, 'id' | 'name' | 'email' | 'whatsappDigits'> | null;
  openLeads: number;
};

export type ClientDetail = {
  client: ClientRecord;
  contacts: ContactRecord[];
  /** The newest first, each with its newest activity first. */
  leads: (LeadRecord & { activities: LeadActivityRecord[] })[];
  renewals: RenewalRecord[];
  accessRecords: AccessRecord[];
};

/* ---------------------------------------------------------------- reading */

/**
 * `inactiveSince` gives every `inactiveProspect` of that date, the longest quiet ones first. For "12 months without activity" pass the
 * date of 12 months ago in Jakarta.
 * Anonymized clients are never listed; `getClient` still reads them.
 */
export async function listClients(
  filter: { stage?: ClientStage; q?: string; inactiveSince?: IsoDate } = {},
): Promise<LimitedList<ClientListItem>> {
  const { stage, q, inactiveSince } = filter;
  if (!isUsableFilter({ dates: [inactiveSince] })) return limitedList<ClientListItem>([]);
  const db = getBusinessDb();
  const openLeads = db
    .select({ clientId: leads.clientId, total: count().as('total') })
    .from(leads)
    .where(notInArray(leads.stage, ['menang', 'kalah']))
    .groupBy(leads.clientId)
    .as('open_leads');
  const rows = await db
    .select({
      id: clients.id,
      name: clients.name,
      kind: clients.kind,
      stage: clients.stage,
      industry: clients.industry,
      firstSource: clients.firstSource,
      ownerId: clients.ownerId,
      lastActivityOn: clients.lastActivityOn,
      revision: clients.revision,
      primaryContact: {
        id: clientContacts.id,
        name: clientContacts.name,
        email: clientContacts.email,
        whatsappDigits: clientContacts.whatsappDigits,
      },
      openLeads: sql<number>`coalesce(${openLeads.total}, 0)`.mapWith(Number),
    })
    .from(clients)
    .leftJoin(clientContacts, and(eq(clientContacts.clientId, clients.id), clientContacts.isPrimary))
    .leftJoin(openLeads, eq(openLeads.clientId, clients.id))
    .where(
      and(
        isNull(clients.anonymizedAt),
        stage ? eq(clients.stage, stage) : undefined,
        inactiveSince ? inactiveProspect(inactiveSince) : undefined,
        matchesClient(q),
      ),
    )
    .orderBy(...(inactiveSince ? [asc(clients.lastActivityOn)] : []), sql`lower(${clients.name})`, asc(clients.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows);
}

export type ClientName = Pick<ClientRecord, 'id' | 'name'>;
const MAX_NAMES = 20;

/**
 * For choosing a client in another module, by people who may not open the clients themselves. So it
 * searches in the names only, and gives nothing else. Without anonymized clients.
 */
export async function listClientNames({ q, limit = MAX_NAMES }: { q?: string; limit?: number } = {}): Promise<LimitedList<ClientName>> {
  const rows = await getBusinessDb()
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(isNull(clients.anonymizedAt), matchesText(q, clients.name)))
    .orderBy(sql`lower(${clients.name})`, asc(clients.id))
    .limit(limit + 1);
  return { items: rows.slice(0, limit), limitReached: rows.length > limit };
}

/** Null for an anonymized client too, because nothing new can be made for it. */
export async function getClientName(id: string): Promise<ClientName | null> {
  if (!isUuid(id)) return null;
  const [client] = await getBusinessDb()
    .select({ id: clients.id, name: clients.name })
    .from(clients)
    .where(and(eq(clients.id, id), isNull(clients.anonymizedAt)));
  return client ?? null;
}

export async function getClient(id: string): Promise<ClientDetail | null> {
  if (!isUuid(id)) return null;
  const db = getBusinessDb();
  const client = await findClient(db, id);
  if (!client) return null;
  const [contacts, clientLeads, activities, clientRenewals, accessRecords] = await Promise.all([
    db
      .select()
      .from(clientContacts)
      .where(eq(clientContacts.clientId, id))
      .orderBy(desc(clientContacts.isPrimary), asc(clientContacts.createdAt), asc(clientContacts.id)),
    db.select().from(leads).where(eq(leads.clientId, id)).orderBy(desc(leads.receivedOn), desc(leads.createdAt)),
    db
      .select()
      .from(leadActivities)
      .where(inArray(leadActivities.leadId, db.select({ id: leads.id }).from(leads).where(eq(leads.clientId, id))))
      .orderBy(desc(leadActivities.happenedOn), desc(leadActivities.createdAt)),
    db.select().from(renewals).where(eq(renewals.clientId, id)).orderBy(asc(renewals.status), asc(renewals.expiresOn)),
    db
      .select()
      .from(clientAccessRecords)
      .where(eq(clientAccessRecords.clientId, id))
      .orderBy(sql`${clientAccessRecords.revokedOn} desc nulls first`, desc(clientAccessRecords.grantedOn)),
  ]);
  return {
    client,
    contacts,
    leads: clientLeads.map((lead) => ({
      ...lead,
      activities: activities.filter((activity) => activity.leadId === lead.id),
    })),
    renewals: clientRenewals,
    accessRecords,
  };
}

/** The name without its legal form, punctuation and capitals: "PT. Contoh Satu" is "contoh satu". */
const comparableName = (name: unknown) => sql`btrim(regexp_replace(
  regexp_replace(lower(${name}), '[^[:alnum:]]+', ' ', 'g'), '(^| )(pt|cv|ud|tbk|persero)(?= |$)', ' ', 'g'))`;

const DUPLICATE_REASONS = ['email', 'whatsapp', 'nama'] as const;
const MAX_DUPLICATES = 10;

/**
 * Clients that may be the same as the one being entered, each once with its strongest reason. A
 * suggestion for the person at the form, so ten are enough. Takes digits as `parseContact` gives them.
 */
export async function findPossibleDuplicates(input: {
  email?: string;
  whatsappDigits?: string;
  name?: string;
}): Promise<{ clientId: string; clientName: string; reason: (typeof DUPLICATE_REASONS)[number] }[]> {
  const email = input.email?.replaceAll('\0', '').trim().toLowerCase();
  const digits = input.whatsappDigits?.replace(/\D/g, '');
  const name = input.name?.replaceAll('\0', '').trim();
  const sameEmail = email ? sql`lower(${clientContacts.email}) = ${email}` : sql`false`;
  const sameNumber = digits ? eq(clientContacts.whatsappDigits, digits) : sql`false`;
  const typedName = comparableName(sql`${name ?? ''}::text`);
  const sameName = name ? sql`(${typedName} <> '' and ${comparableName(clients.name)} = ${typedName})` : sql`false`;

  const strongest = sql<number>`min(case when ${sameEmail} then 0 when ${sameNumber} then 1 else 2 end)`;
  const rows = await getBusinessDb()
    .select({ clientId: clients.id, clientName: clients.name, strongest: strongest.mapWith(Number) })
    .from(clients)
    .leftJoin(clientContacts, eq(clientContacts.clientId, clients.id))
    .where(and(isNull(clients.anonymizedAt), or(sameEmail, sameNumber, sameName)))
    .groupBy(clients.id)
    .orderBy(strongest, asc(clients.name), asc(clients.id))
    .limit(MAX_DUPLICATES);
  return rows.map(({ strongest: reason, ...client }) => ({ ...client, reason: DUPLICATE_REASONS[reason]! }));
}

/* ----------------------------------------------------------------- client */

async function findClient(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ClientRecord | null> {
  const [client] = await tx.select().from(clients).where(eq(clients.id, id));
  return client ?? null;
}

/** Without `id` this creates a client. With `id` a field that is left out keeps what is stored. */
export async function saveClient(
  input: ClientInput & { id?: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ClientRecord>> {
  const { id, expectedRevision } = input;
  const values = {
    name: input.name,
    kind: input.kind,
    stage: input.stage,
    locale: input.locale,
    industry: input.industry,
    website: input.website,
    billingName: input.billingName,
    billingAddress: input.billingAddress,
    taxId: input.taxId,
    firstSource: input.firstSource,
    firstSourceDetail: input.firstSourceDetail,
    ownerId: storedId(input.ownerId),
    notes: input.notes,
  };
  return runMutation({
    actor,
    operationId,
    kind: 'client.save',
    input,
    run: async (tx) => {
      const stored = id === undefined ? null : await lockEditableClient(tx, id);
      if (stored && 'ok' in stored) return stored;
      if (stored && stored.revision !== expectedRevision) return conflict(stored.revision);
      if (values.ownerId && values.ownerId !== stored?.ownerId) {
        const refusal = await refuseOwner(tx, values.ownerId);
        if (refusal) return refusal;
      }
      // Only a person's own choice counts, not a form that sends the stage of a won lead back.
      let enteredAsClient = stored?.enteredAsClient ?? false;
      if (values.stage === 'prospek') enteredAsClient = false;
      if (values.stage === 'klien' && stored?.stage !== 'klien') enteredAsClient = true;
      if (!stored) {
        const [created] = await tx
          .insert(clients)
          .values({ ...values, enteredAsClient, lastActivityOn: todayJakarta() })
          .returning({ id: clients.id });
        await writeAudit(tx, { actor, action: 'client.create', entityType: 'client', entityId: created!.id });
        return { entityId: created!.id };
      }
      await tx
        .update(clients)
        .set({ ...values, enteredAsClient, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(clients.id, stored.id));
      await writeAudit(tx, {
        actor,
        action: 'client.update',
        entityType: 'client',
        entityId: stored.id,
        fields: changedFields(stored, values),
      });
      return { entityId: stored.id };
    },
    load: findClient,
  });
}

/* --------------------------------------------------------------- contacts */

async function findContact(tx: Pick<BusinessTx, 'select'>, id: string): Promise<ContactRecord | null> {
  const [contact] = await tx.select().from(clientContacts).where(eq(clientContacts.id, id));
  return contact ?? null;
}

/**
 * A client with contacts always has exactly one primary contact. The first contact becomes it, and
 * making another one primary takes the mark off the old one. The locked client keeps two people from
 * doing that at the same moment.
 */
export async function saveContact(
  input: ContactInput & { id?: string; clientId: string; expectedRevision?: number },
  actor: Actor,
  operationId: string,
): Promise<MutationResult<ContactRecord>> {
  const { id, expectedRevision } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'contact.save',
    input,
    run: async (tx) => {
      const client = await lockEditableClient(tx, input.clientId);
      if ('ok' in client) return client;
      const clientId = client.id;
      const stored = id === undefined ? null : isUuid(id) ? await findContact(tx, id) : undefined;
      if (stored === undefined || (id !== undefined && stored?.clientId !== clientId)) return NOT_FOUND;
      if (stored && stored.revision !== expectedRevision) return conflict(stored.revision);

      const ofClient = eq(clientContacts.clientId, clientId);
      const [primary] = await tx
        .select({ id: clientContacts.id })
        .from(clientContacts)
        .where(and(ofClient, clientContacts.isPrimary));
      if (stored?.isPrimary && input.isPrimary === false) {
        return invalid('primary_contact_required', 'Pilih kontak lain sebagai kontak utama lebih dulu.');
      }
      const values = {
        name: input.name,
        roleTitle: input.roleTitle,
        email: input.email,
        whatsappDigits: input.whatsappDigits,
        isPrimary: primary ? input.isPrimary : true,
        isBilling: input.isBilling,
      };
      if (values.isPrimary && primary && primary.id !== stored?.id) {
        // Its revision moves too, or an old form of that contact could take the mark back unnoticed.
        await tx
          .update(clientContacts)
          .set({ isPrimary: false, revision: sql`${clientContacts.revision} + 1`, updatedAt: new Date() })
          .where(eq(clientContacts.id, primary.id));
      }

      if (!stored) {
        const [created] = await tx
          .insert(clientContacts)
          .values({ ...values, clientId })
          .returning({ id: clientContacts.id });
        await recordClientActivity(tx, clientId, todayJakarta());
        await writeAudit(tx, { actor, action: 'contact.create', entityType: 'contact', entityId: created!.id });
        return { entityId: created!.id };
      }
      await tx
        .update(clientContacts)
        .set({ ...values, revision: stored.revision + 1, updatedAt: new Date() })
        .where(eq(clientContacts.id, stored.id));
      await writeAudit(tx, {
        actor,
        action: 'contact.update',
        entityType: 'contact',
        entityId: stored.id,
        fields: changedFields(stored, values),
      });
      return { entityId: stored.id };
    },
    load: findContact,
  });
}

/* ----------------------------------------------------------------- access */

async function findAccessRecord(tx: Pick<BusinessTx, 'select'>, id: string): Promise<AccessRecord | null> {
  const [record] = await tx.select().from(clientAccessRecords).where(eq(clientAccessRecords.id, id));
  return record ?? null;
}

/** Always a new record: these are a history, so a change of holder is a revoke and a new record. */
export async function saveAccessRecord(
  input: AccessRecordInput,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<AccessRecord>> {
  const { clientId, serviceName, accountHint, holderName, vaultReference, grantedOn } = input;
  return runMutation({
    actor,
    operationId,
    kind: 'access.create',
    input,
    run: async (tx) => {
      const client = await lockEditableClient(tx, clientId);
      if ('ok' in client) return client;
      // With a mistyped year it could never be revoked.
      if (grantedOn > todayJakarta()) {
        return invalid('date_in_future', 'Isi tanggal saat akses sudah diberikan, paling lambat hari ini.');
      }
      const [created] = await tx
        .insert(clientAccessRecords)
        .values({ clientId, serviceName, accountHint, holderName, vaultReference, grantedOn })
        .returning({ id: clientAccessRecords.id });
      await writeAudit(tx, { actor, action: 'access.create', entityType: 'access', entityId: created!.id });
      return { entityId: created!.id };
    },
    load: findAccessRecord,
  });
}

/**
 * The first revoke stands. Sending the same date again succeeds and changes nothing; another date is
 * refused with `already_revoked`, so nobody believes that theirs was stored.
 */
export async function revokeAccessRecord(
  id: string,
  revokedOn: IsoDate,
  actor: Actor,
  operationId: string,
): Promise<MutationResult<AccessRecord>> {
  return runMutation({
    actor,
    operationId,
    kind: 'access.revoke',
    input: { id, revokedOn },
    run: async (tx) => {
      const found = isUuid(id) ? await findAccessRecord(tx, id) : null;
      if (!found) return NOT_FOUND;
      const client = await lockEditableClient(tx, found.clientId);
      if ('ok' in client) return client;
      // Read again: someone else may have revoked it while this waited for the client.
      const record = (await findAccessRecord(tx, id))!;
      if (record.revokedOn === revokedOn) return { entityId: record.id };
      if (record.revokedOn) return invalid('already_revoked', 'Akses ini sudah dicabut dengan tanggal lain.');
      if (revokedOn < record.grantedOn) {
        return invalid('revoked_before_granted', 'Tanggal dicabut lebih awal dari tanggal akses diberikan.');
      }
      if (revokedOn > todayJakarta()) {
        return invalid('date_in_future', 'Isi tanggal saat akses sudah dicabut, paling lambat hari ini.');
      }
      await tx
        .update(clientAccessRecords)
        .set({ revokedOn, updatedAt: new Date() })
        .where(eq(clientAccessRecords.id, record.id));
      await writeAudit(tx, {
        actor,
        action: 'access.revoke',
        entityType: 'access',
        entityId: record.id,
        fields: ['revokedOn'],
      });
      return { entityId: record.id };
    },
    load: findAccessRecord,
  });
}
