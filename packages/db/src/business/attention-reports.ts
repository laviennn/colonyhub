import { sql } from 'drizzle-orm';
import { clampDay, periodOf, periodRange, shiftPeriod } from '@colonyhub/content/business';
import { attentionItem, type AttentionRule } from './attention-shared';
import { LIST_LIMIT } from './lists';
import { getBusinessDb } from './runtime';

const DUE_DAY = 5;

/**
 * The report on last month of every Grow or Scale project that ran then, until it is shared. A project
 * that was closed since still needs its last one. Reads `client_reports` of 0011.
 */
export const reportDue: AttentionRule = {
  menu: 'reports',
  async find(context) {
    const thisMonth = periodOf(context.today);
    const period = shiftPeriod(thisMonth, -1);
    const { start, end } = periodRange(period);
    const { rows } = await getBusinessDb().execute<{ name: string; projectId: string; reportId: string | null; clientName: string }>(sql`
      select p.name, p.id as "projectId", r.id as "reportId", c.name as "clientName"
      from client_projects p
      join clients c on c.id = p.client_id and c.anonymized_at is null
      left join client_reports r on r.project_id = p.id and r.period = ${period}
      where p.model in ('grow', 'scale')
        and p.start_on <= ${end}::date
        and (p.status = 'berjalan' or (p.status = 'selesai' and p.closed_on >= ${start}::date))
        and r.status is distinct from 'dibagikan'
      order by lower(p.name), p.id
      limit ${LIST_LIMIT}`);
    return rows.map(({ name, projectId, reportId, clientName }) =>
      attentionItem(context, {
        clientName,
        dueOn: clampDay(thisMonth, DUE_DAY),
        kind: 'report_due',
        menu: 'reports',
        title: `Monthly report ${name}`,
        href: reportId ? `/reports/${reportId}` : `/reports?project=${projectId}`,
      }),
    );
  },
};
