import { asc, desc, eq, sql } from 'drizzle-orm';
import { isUuid } from '../repository';
import { getBusinessDb } from './runtime';
import { clientProjects, leads } from './schema';

export type ClientWork = { projects: { id: string; name: string }[]; leads: { id: string; title: string }[] };

/** What an invoice, expense or retainer of this client can belong to. Names only. */
export async function listClientWork(clientId: string): Promise<ClientWork> {
  if (!isUuid(clientId)) return { projects: [], leads: [] };
  const db = getBusinessDb();
  const [projects, itsLeads] = await Promise.all([
    db
      .select({ id: clientProjects.id, name: clientProjects.name })
      .from(clientProjects)
      .where(eq(clientProjects.clientId, clientId))
      .orderBy(sql`lower(${clientProjects.name})`, asc(clientProjects.id)),
    db
      .select({ id: leads.id, title: leads.title })
      .from(leads)
      .where(eq(leads.clientId, clientId))
      .orderBy(desc(leads.receivedOn), asc(leads.id)),
  ]);
  return { projects, leads: itsLeads };
}
