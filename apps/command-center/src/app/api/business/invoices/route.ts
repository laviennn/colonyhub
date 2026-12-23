import {
  INVOICE_STATES,
  invoiceDraftSchema,
  isoDateSchema,
  LEAD_SOURCES,
  periodSchema,
  UNIT_SLUGS,
  z,
} from '@colonyhub/content/business';
import { listInvoices, saveInvoiceDraft } from '@colonyhub/db';
import { businessRoute, createBody, created } from '@/lib/business-route';
import { filterSchema } from '@/lib/filter-schema';
import { PROPOSAL_MAX_BYTES } from '@/lib/upload-limits';

/** `paidIn` and `openAt` open what is behind a figure of the summary, and `unit` to `source` a row of a breakdown. */
export const GET = businessRoute({
  menu: 'finance',
  action: 'view',
  schema: filterSchema({
    clientId: z.string().uuid(),
    projectId: z.string().uuid(),
    state: z.enum(INVOICE_STATES),
    period: periodSchema,
    paidIn: periodSchema,
    openAt: isoDateSchema,
    unit: z.enum(UNIT_SLUGS),
    model: z.enum(['seed', 'grow', 'scale', 'tanpa-model']),
    source: z.enum(LEAD_SOURCES),
  }).omit({ q: true }),
  handler: async ({ input }) => ({ ok: true, value: await listInvoices(input) }),
});

export const POST = businessRoute({
  menu: 'finance',
  action: 'create',
  also: [{ menu: 'finance', action: 'view' }],
  schema: createBody(invoiceDraftSchema),
  maxBytes: PROPOSAL_MAX_BYTES,
  handler: async ({ input, actor }) => created(await saveInvoiceDraft(input.input, actor, input.operationId)),
});
