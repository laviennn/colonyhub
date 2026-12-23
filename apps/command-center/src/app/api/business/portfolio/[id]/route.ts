import { portfolioInputSchema } from '@colonyhub/content/business';
import { findPublicFiles, getPortfolio, savePortfolio } from '@colonyhub/db';
import { businessRoute, changeBody } from '@/lib/business-route';
import { getFileStore } from '@/lib/file-store';
import { PORTFOLIO_MAX_BYTES } from '@/lib/upload-limits';

export const GET = businessRoute({
  menu: 'portfolio',
  action: 'view',
  handler: async ({ params }) => {
    const detail = await getPortfolio(params.id!);
    return detail ? { ok: true, value: detail } : { ok: false, reason: 'not_found' };
  },
});

/** The browser only names the files. Their public address comes from the store. */
export const PATCH = businessRoute({
  menu: 'portfolio',
  action: 'edit',
  schema: changeBody(portfolioInputSchema),
  maxBytes: PORTFOLIO_MAX_BYTES,
  handler: async ({ params, input: { patch, expectedRevision, operationId }, actor }) => {
    const current = await getPortfolio(params.id!);
    const known = new Set([current?.draft, current?.published].flatMap((work) => [work?.heroImage, ...(work?.gallery ?? [])]).map((image) => image?.fileId));
    const added = [patch.heroImage, ...patch.gallery].flatMap((image) =>
      image?.fileId && !known.has(image.fileId) ? [image.fileId] : [],
    );
    const sources: Record<string, string> = {};
    for (const { id, pathname } of await findPublicFiles(added)) {
      const url = await getFileStore().publicUrl(pathname);
      if (url) sources[id] = url;
    }
    return savePortfolio(params.id!, patch, expectedRevision, actor, operationId, { sources });
  },
});
