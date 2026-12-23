import crypto from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { todayJakarta } from '@colonyhub/content/business';
import { isUuid, type UserRecord } from '../repository';
import { hasMenuPermission, type MenuAction, type MenuKey } from '../menus';
import { getBusinessDb, runMutation, writeAudit, type Actor, type BusinessTx, type MutationResult } from './runtime';
import { storedFiles } from './schema';
import { errorName } from './worker-runs';

export type StoredFileRecord = typeof storedFiles.$inferSelect;
export type StoreKind = StoredFileRecord['store'];

const EXTENSIONS = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
} as const;
export type FileContentType = keyof typeof EXTENSIONS;

const UNOWNED_LIFETIME_MS = 24 * 60 * 60 * 1000;
const MAX_NAME_LENGTH = 200;

/**
 * The records a file can belong to: which store it must be in, and who may read it. A phase that keeps
 * files adds its record here. A type that is not in this list can be read by nobody.
 */
const FILE_OWNERS = {
  expense: { store: 'private', menu: 'finance', action: 'view' },
  payment: { store: 'private', menu: 'finance', action: 'view' },
  portfolio: { store: 'public', menu: 'portfolio', action: 'view' },
} as const satisfies Record<string, { store: StoreKind; menu: MenuKey; action: MenuAction }>;
export type FileOwnerType = keyof typeof FILE_OWNERS;

function isFileOwnerType(value: string): value is FileOwnerType {
  return Object.hasOwn(FILE_OWNERS, value);
}

/** Reads the type from the first bytes. A name or a Content-Type header can claim anything. */
export function sniffContentType(bytes: Uint8Array): FileContentType | null {
  const head = Buffer.from(bytes.subarray(0, 12)).toString('latin1');
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg';
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png';
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp';
  if (head.startsWith('%PDF-')) return 'application/pdf';
  return null;
}

/** The last part of the name without control and invisible characters. It is only ever shown. */
function cleanName(name: string, contentType: FileContentType): string {
  const base = (name.split(/[/\\]/).at(-1) ?? '').replace(/\p{C}/gu, '').trim();
  return /^\.*$/.test(base) ? `berkas.${EXTENSIONS[contentType]}` : [...base].slice(0, MAX_NAME_LENGTH).join('');
}

/** The name for a saved copy. Its extension says what the content is, whatever the uploader typed. */
export function downloadName(file: Pick<StoredFileRecord, 'originalName' | 'contentType'>): string {
  const stem = file.originalName.replace(/[. ]+$/, '').replace(/\.[a-z][a-z0-9]{0,4}$/i, '') || 'berkas';
  return `${stem}.${EXTENSIONS[file.contentType as FileContentType] ?? 'bin'}`;
}

export type RegisterFileInput = {
  operationId: string;
  store: StoreKind;
  originalName: string;
  /** What sniffContentType found, not what the browser said. */
  contentType: FileContentType;
  byteSize: number;
  sha256: string;
};

/**
 * Stores the row of a new file, without an owner. Call it before the object is written: if that never
 * happens, removeExpiredFiles still knows the pathname. A retry returns the same row, so it writes the
 * object to the same place again.
 */
export async function registerFile(
  input: RegisterFileInput,
  actor: Actor,
): Promise<MutationResult<StoredFileRecord>> {
  const { operationId, store, contentType, byteSize, sha256 } = input;
  const originalName = cleanName(input.originalName, contentType);
  const uploadedBy = actor.userId;
  if (!uploadedBy) throw new Error('Only a signed-in user can upload a file.');
  return runMutation({
    actor,
    operationId,
    kind: 'file.upload',
    input: { store, originalName, contentType, byteSize, sha256 },
    run: async (tx) => {
      const pathname = `${todayJakarta().slice(0, 4)}/${crypto.randomUUID()}.${EXTENSIONS[contentType]}`;
      const [row] = await tx
        .insert(storedFiles)
        .values({ store, pathname, originalName, contentType, byteSize, sha256, uploadedBy })
        .returning({ id: storedFiles.id });
      await writeAudit(tx, { actor, action: 'file.upload', entityType: 'file', entityId: row!.id });
      return { entityId: row!.id };
    },
    load: findFile,
  });
}

async function findFile(tx: Pick<BusinessTx, 'select'>, id: string): Promise<StoredFileRecord | null> {
  const [row] = await tx
    .select()
    .from(storedFiles)
    .where(and(eq(storedFiles.id, id), isNull(storedFiles.deletedAt)));
  return row ?? null;
}

export async function findStoredFile(id: string): Promise<StoredFileRecord | null> {
  return isUuid(id) ? findFile(getBusinessDb(), id) : null;
}

/**
 * Gives a file its owner, in the transaction that saves the owner. False when the file is gone, in the
 * wrong store, already owned, or uploaded by someone else. With `movedFrom`, the id of the record that
 * `ownerId` replaces, the file of that record may move along, whoever uploaded it.
 */
export async function attachFile(
  tx: BusinessTx,
  input: { fileId: string; ownerType: FileOwnerType; ownerId: string; actor: Actor; movedFrom?: string },
): Promise<boolean> {
  const { fileId, ownerType, ownerId, actor, movedFrom } = input;
  if (!isUuid(fileId)) return false;
  const isOwnUpload = actor.userId
    ? and(isNull(storedFiles.ownerType), eq(storedFiles.uploadedBy, actor.userId))
    : undefined;
  const isMoving = movedFrom
    ? and(eq(storedFiles.ownerType, ownerType), eq(storedFiles.ownerId, movedFrom))
    : undefined;
  if (!isOwnUpload && !isMoving) return false;
  const attached = await tx
    .update(storedFiles)
    .set({ ownerType, ownerId, updatedAt: new Date() })
    .where(
      and(
        eq(storedFiles.id, fileId),
        eq(storedFiles.store, FILE_OWNERS[ownerType].store),
        isNull(storedFiles.deletedAt),
        or(isOwnUpload, isMoving),
      ),
    )
    .returning({ id: storedFiles.id });
  return attached.length > 0;
}

/** For a file that its record no longer uses. It is removed 24 hours later. */
export async function detachFile(tx: BusinessTx, fileId: string): Promise<void> {
  await tx
    .update(storedFiles)
    .set({ ownerType: null, ownerId: null, updatedAt: new Date() })
    .where(and(eq(storedFiles.id, fileId), isNotNull(storedFiles.ownerType)));
}

/** Without an owner only the uploader reads a file; after that only the owner's permission counts. */
export function canReadFile(user: UserRecord, file: StoredFileRecord): boolean {
  if (file.deletedAt) return false;
  if (file.ownerType === null) return file.uploadedBy === user.id;
  if (!isFileOwnerType(file.ownerType)) return false;
  const { menu, action } = FILE_OWNERS[file.ownerType];
  return hasMenuPermission(user, menu, action);
}

/**
 * Removes the files that have had no owner for 24 hours. The row is marked as deleted first, so nobody
 * can read or attach it any more. Then, in one transaction per file, the row is deleted and the object
 * removed. The row goes first, so a record that still points at the file stops the removal before the
 * object is touched. When the object cannot be removed, the marked row comes back with its pathname and
 * a later run tries again, after the files that have not failed.
 *
 * One file can take as long as the store's own time limit and holds a database connection meanwhile. So a
 * run takes at most `maxFiles` and starts none after `stopAt` (milliseconds since 1970); `left` says how
 * many wait for the next run. Rows that someone else holds are skipped, so two runs cannot deadlock.
 */
export async function removeExpiredFiles(
  now: Date,
  store: { remove(store: StoreKind, pathname: string): Promise<void> },
  { maxFiles = 100, stopAt = Infinity }: { maxFiles?: number; stopAt?: number } = {},
): Promise<{ removed: number; failed: number; left: number }> {
  const db = getBusinessDb();
  const expired = db
    .select({ id: storedFiles.id })
    .from(storedFiles)
    .where(
      and(
        isNull(storedFiles.ownerType),
        isNull(storedFiles.deletedAt),
        lt(storedFiles.updatedAt, new Date(now.getTime() - UNOWNED_LIFETIME_MS)),
      ),
    )
    .for('update', { skipLocked: true });
  await db.update(storedFiles).set({ deletedAt: now }).where(inArray(storedFiles.id, expired));

  const marked = await db
    .select({ id: storedFiles.id, store: storedFiles.store, pathname: storedFiles.pathname })
    .from(storedFiles)
    .where(isNotNull(storedFiles.deletedAt))
    .orderBy(asc(storedFiles.updatedAt), asc(storedFiles.id));
  let [removed, failed, tried] = [0, 0, 0];
  for (const file of marked) {
    if (tried >= maxFiles || Date.now() >= stopAt) break;
    tried += 1;
    const thisFile = eq(storedFiles.id, file.id);
    try {
      removed += await db.transaction(async (tx) => {
        // No row means that another run is removing this file, or has just done so.
        const [held] = await tx
          .select({ id: storedFiles.id })
          .from(storedFiles)
          .where(thisFile)
          .for('update', { skipLocked: true });
        if (!held) return 0;
        await tx.delete(storedFiles).where(thisFile);
        await store.remove(file.store, file.pathname);
        return 1;
      });
    } catch (error) {
      failed += 1;
      console.error(
        `[business] ${JSON.stringify({ job: 'remove-expired-files', fileId: file.id, name: errorName(error) })}`,
      );
      const free = db.select({ id: storedFiles.id }).from(storedFiles).where(thisFile).for('update', { skipLocked: true });
      await db.update(storedFiles).set({ updatedAt: new Date() }).where(inArray(storedFiles.id, free));
    }
  }
  return { removed, failed, left: marked.length - tried };
}

/**
 * For public images that must not stay open for another day, such as those of work that was taken off the
 * site. The next `removeExpiredFiles` removes them, and the route that asked runs it right away.
 */
export async function discardFiles(tx: BusinessTx, fileIds: string[]): Promise<void> {
  if (fileIds.length === 0) return;
  const now = new Date();
  await tx
    .update(storedFiles)
    .set({ ownerType: null, ownerId: null, deletedAt: now, updatedAt: now })
    .where(inArray(storedFiles.id, fileIds));
}

/** Where uploaded images are, for the route that has to find their public address. */
export async function findPublicFiles(ids: string[]): Promise<{ id: string; pathname: string }[]> {
  const usable = ids.filter(isUuid);
  if (usable.length === 0) return [];
  return getBusinessDb()
    .select({ id: storedFiles.id, pathname: storedFiles.pathname })
    .from(storedFiles)
    .where(and(inArray(storedFiles.id, usable), eq(storedFiles.store, 'public'), isNull(storedFiles.deletedAt)));
}
