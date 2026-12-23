import { reportInputSchema } from '@colonyhub/content/business';
import { getReport, saveReport } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { REPORT_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'reports',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getReport(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** Replaces the whole content. A report that was shared becomes a draft again and its link closes. */
export const PATCH = businessRoute({
  menu: 'reports',
  action: 'edit',
  schema: changeBody(reportInputSchema),
  maxBytes: REPORT_MAX_BYTES,
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) => {
    const { projectId, period, ...content } = patch;
    return saveReport({ id: params.id!, projectId, period, content, expectedRevision }, actor, operationId);
  },
});
