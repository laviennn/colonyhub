import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

const PATHNAME_RE = /^\d{4}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;
const TYPES: Record<string, string> = { jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };

/**
 * The public images of a computer without Vercel Blob, from the folder that the Command Center writes to.
 * For development and tests: on Vercel, and without COLONYHUB_FILES_DIR, there is nothing here.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ path: string[] }> }) {
  const notFound = new NextResponse(null, { status: 404 });
  const dir = process.env.COLONYHUB_FILES_DIR;
  const pathname = (await params).path.join('/');
  if (process.env.VERCEL || !dir || !PATHNAME_RE.test(pathname)) return notFound;
  try {
    const bytes = await fs.readFile(path.join(dir, 'public', pathname));
    return new NextResponse(new Uint8Array(bytes), {
      headers: { 'Content-Type': TYPES[pathname.split('.').at(-1)!]!, 'Cache-Control': 'no-store' },
    });
  } catch {
    return notFound;
  }
}
