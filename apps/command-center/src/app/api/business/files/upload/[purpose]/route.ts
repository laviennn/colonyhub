import crypto from 'node:crypto';
import { registerFile, sniffContentType, type StoreKind } from '@colonyhub/db';
import { businessRoute, refuse, type Access } from '@/lib/business-route';
import { getFileStore } from '@/lib/file-store';
import { IMAGE_TYPES, MAX_UPLOAD_BYTES, type UploadedFile, type UploadPurpose } from '@/lib/upload-limits';

const PURPOSES = {
  pengeluaran: { menu: 'finance', action: 'create' },
  pembayaran: { menu: 'finance', action: 'publish' },
  'honor-kol': { menu: 'kol', action: 'edit' },
  portofolio: { menu: 'portfolio', action: 'edit' },
} as const satisfies Record<UploadPurpose, Access>;

/** The body is the file itself; its name and the operation id come in headers. */
export const POST = businessRoute({
  authorize: async ({ params }) =>
    Object.hasOwn(PURPOSES, params.purpose ?? '') ? PURPOSES[params.purpose as UploadPurpose] : null,
  maxBytes: MAX_UPLOAD_BYTES,
  handler: async ({ request, params, actor }) => {
    const isPublic = params.purpose === 'portofolio';
    const bytes = new Uint8Array(await request.arrayBuffer());
    const contentType = sniffContentType(bytes);
    if (!contentType || (isPublic && !IMAGE_TYPES.includes(contentType))) {
      return refuse(
        415,
        'unsupported_file',
        `Isi berkas ini bukan ${isPublic ? 'JPG, PNG, atau WebP' : 'JPG, PNG, WebP, atau PDF'}.`,
      );
    }

    const files = getFileStore();
    const store: StoreKind = isPublic ? 'public' : 'private';
    const registered = await registerFile(
      {
        operationId: request.headers.get('x-operation-id') ?? '',
        store,
        originalName: decodeName(request.headers.get('x-file-name')),
        contentType,
        byteSize: bytes.length,
        sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
      },
      actor,
    );
    if (!registered.ok) return registered;

    // After the row, and again on a retry, because the first attempt may have stopped here.
    const { id, pathname, originalName, byteSize } = registered.value;
    const { url } = await files.put({ store, pathname, bytes, contentType });
    const value: UploadedFile = { id, url, originalName, contentType, byteSize };
    return { ok: true, value, replayed: registered.replayed, status: 201 };
  },
});

function decodeName(header: string | null): string {
  try {
    return decodeURIComponent(header ?? '');
  } catch {
    return '';
  }
}
