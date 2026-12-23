import { periodSchema, REPORT_STATUSES, reportInputSchema, z } from '@colonyhub/content/business';
import { listReports, saveReport } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { REPORT_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'reports',
  action: 'view',
  schema: filterSchema({ status: z.enum(REPORT_STATUSES), period: periodSchema, projectId: z.string().uuid() }),
  handler: async ({ input }) => ({ ok: true, value: await listReports(input) }),
});

export const POST = businessRoute({
  menu: 'reports',
  action: 'create',
  schema: createBody(reportInputSchema),
  maxBytes: REPORT_MAX_BYTES,
  handler: async ({ input: { input, operationId }, actor }) => {
    const { projectId, period, ...content } = input;
    return created(await saveReport({ projectId, period, content }, actor, operationId));
  },
});
