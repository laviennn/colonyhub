import { and, asc, eq } from 'drizzle-orm';
import { SOCIAL_MESSAGES, type SocialRefusalCode } from '@colonyhub/content/business';
import { isUuid } from '../repository';
import { invalid } from './client-lock';
import { LIST_LIMIT, limitedList, type LimitedList } from './lists';
import { getBusinessDb, type BusinessTx, type MutationFailure } from './runtime';
import { clientProjects } from './schema';

/* What the content calendar and the creators share. */

/** `field` marks the input that has to change. */
export const socialRefusal = (code: SocialRefusalCode, field?: string): MutationFailure =>
  invalid(code, SOCIAL_MESSAGES[code], field ? { [field]: SOCIAL_MESSAGES[code] } : undefined);

/** Null when this project is one of the client. The caller holds the client, and a project never moves. */
export async function refuseProject(tx: BusinessTx, clientId: string, projectId: string): Promise<MutationFailure | null> {
  const [project] = isUuid(projectId)
    ? await tx
        .select({ id: clientProjects.id })
        .from(clientProjects)
        .where(and(eq(clientProjects.id, projectId), eq(clientProjects.clientId, clientId)))
    : [];
  return project ? null : socialRefusal('project_not_found', 'projectId');
}

/** For choosing a project of a client, by people who may not open the projects: ids and names only. */
export async function listProjectNames(clientId: string): Promise<LimitedList<{ id: string; name: string }>> {
  if (!isUuid(clientId)) return limitedList<{ id: string; name: string }>([]);
  const rows = await getBusinessDb()
    .select({ id: clientProjects.id, name: clientProjects.name })
    .from(clientProjects)
    .where(eq(clientProjects.clientId, clientId))
    .orderBy(asc(clientProjects.name), asc(clientProjects.id))
    .limit(LIST_LIMIT + 1);
  return limitedList(rows);
}
