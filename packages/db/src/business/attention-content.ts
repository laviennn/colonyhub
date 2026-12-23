import { sql } from 'drizzle-orm';
import { periodOf, shiftDate, type IsoDate } from '@colonyhub/content/business';
import { attentionItem, type AttentionRule } from './attention-shared';
import { LIST_LIMIT } from './lists';
import { getBusinessDb } from './runtime';

/** Content that goes live within two days and is not approved yet. Reads `content_items` of 0010. */
export const contentDue: AttentionRule = {
  menu: 'content-calendar',
  async find(context) {
    const { rows } = await getBusinessDb().execute<{ title: string; clientId: string; dueOn: IsoDate; clientName: string }>(sql`
      select i.title, i.client_id as "clientId", i.planned_on::text as "dueOn", c.name as "clientName"
      from content_items i
      join clients c on c.id = i.client_id and c.anonymized_at is null
      left join client_projects p on p.id = i.project_id
      where i.status in ('ide', 'dikerjakan', 'menunggu_klien')
        and i.planned_on <= ${shiftDate(context.today, { days: 2 })}::date
        and (p.id is null or p.status = 'berjalan')
      order by i.planned_on, i.id
      limit ${LIST_LIMIT}`);
    return rows.map(({ title, clientId, dueOn, clientName }) =>
      attentionItem(context, {
        clientName,
        dueOn,
        kind: 'content_due',
        menu: 'content-calendar',
        title: `Content ${title} not approved yet`,
        href: `/content-calendar?bulan=${periodOf(dueOn)}&klien=${clientId}`,
      }),
    );
  },
};
