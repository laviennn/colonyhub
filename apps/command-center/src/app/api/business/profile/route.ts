import { businessProfileInputSchema, z } from '@colonyhub/content/business';
import { getBusinessProfile, saveBusinessProfile } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';

/** The value is null until the profile is saved for the first time. */
export const GET = businessRoute({
  menu: 'settings',
  action: 'view',
  superadminOnly: true,
  handler: async () => ({ ok: true, value: await getBusinessProfile() }),
});

export const PATCH = businessRoute({
  menu: 'settings',
  action: 'edit',
  superadminOnly: true,
  schema: changeBody(businessProfileInputSchema, { from: 0 }).extend({ confirmBankChange: z.boolean().optional() }),
  handler: async ({ input, actor }) =>
    saveBusinessProfile(input.patch, input.expectedRevision, actor, input.operationId, {
      confirmBankChange: input.confirmBankChange,
    }),
});
