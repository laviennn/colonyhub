import { canReadFile, downloadName, findStoredFile } from '@colonyhub/db';
import { businessRoute } from '@/lib/business-route';
import { getFileStore } from '@/lib/file-store';

export const GET = businessRoute({
  recordType: 'file',
  allow: async ({ params, user }) => {
    const file = await findStoredFile(params.id!);
    return file && canReadFile(user, file);
  },
  handler: async ({ params }) => {
    const file = await findStoredFile(params.id!);
    const object = file && (await getFileStore().read(file.pathname, file.store));
    if (!object) return { ok: false, reason: 'not_found' };
    return new Response(object.stream, {
      headers: {
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff',
        // The type found in the content at upload, which is never one that can run a script.
        'Content-Type': file.contentType,
        'Content-Disposition': contentDisposition(downloadName(file)),
      },
    });
  },
});

function contentDisposition(name: string): string {
  const plain = name.replace(/[^\w .()-]/g, '_');
  const encoded = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `inline; filename="${plain}"; filename*=UTF-8''${encoded}`;
}
