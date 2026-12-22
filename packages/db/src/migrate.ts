import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import postgres from 'postgres';

const MIGRATION_TARGETS = ['local', 'preview', 'production'] as const;
export type MigrationTarget = (typeof MIGRATION_TARGETS)[number];

export const MIGRATIONS_DIR = fileURLToPath(new URL('../drizzle', import.meta.url));

/** Arbitrary, but must stay the same in every version of the runner: it serialises concurrent runs. */
const ADVISORY_LOCK_KEY = 5_209_147;

export class MigrationChecksumError extends Error {
  override name = 'MigrationChecksumError';
  constructor(readonly file: string) {
    super(`${file} was already applied, but its content has changed. Add a new migration instead.`);
  }
}

export type ConnectionTarget = { hosts: string[]; user: string; password: string; database: string };

/**
 * Asks the driver itself where it would connect, because a URL can name several hosts, fall back to
 * PG* variables, or override the user and database in its query string. Opens no connection.
 */
export function readConnectionTarget(databaseUrl: string): ConnectionTarget {
  if (!databaseUrl.trim()) throw new Error('DATABASE_URL is empty.');
  let options: ReturnType<typeof postgres>['options'];
  try {
    options = postgres(databaseUrl, { max: 1 }).options;
  } catch {
    // The original error carries the whole URL, password included.
    throw new Error('DATABASE_URL is not a valid Postgres URL.');
  }
  const startup: Record<string, unknown> = options.connection ?? {};
  return {
    hosts: options.path ? [options.path] : options.host,
    user: String(startup.user || options.user),
    password: String(options.pass ?? ''),
    database: String(startup.database || options.database),
  };
}

export function isLocalDatabase(databaseUrl: string): boolean {
  return readConnectionTarget(databaseUrl).hosts.every(
    (host) => host === 'localhost' || host === '127.0.0.1',
  );
}

/** Someone has to name the database they are about to write to, by user and host. */
export function assertConfirmed(databaseUrl: string, confirm: string | undefined): void {
  const { user, hosts } = readConnectionTarget(databaseUrl);
  if (confirm !== `${user}@${hosts.join(',')}`) {
    throw new Error('A database that is not local needs --confirm=user@host that exactly matches DATABASE_URL.');
  }
}

export function assertMigrationAllowed(input: {
  target: MigrationTarget;
  databaseUrl: string;
  confirm?: string;
}): void {
  const { target, databaseUrl, confirm } = input;
  if (!MIGRATION_TARGETS.includes(target)) {
    throw new Error(`--target must be one of: ${MIGRATION_TARGETS.join(', ')}.`);
  }
  if (target === 'local') {
    if (!isLocalDatabase(databaseUrl)) {
      throw new Error('--target=local only accepts a database on localhost.');
    }
    return;
  }
  assertConfirmed(databaseUrl, confirm);
}

function readMigrationFiles(dir: string): { name: string; content: string; checksum: string }[] {
  return fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => {
      const content = fs.readFileSync(path.join(dir, name), 'utf8');
      return { name, content, checksum: createHash('sha256').update(content).digest('hex') };
    });
}

function createdTables(sqlText: string): string[] {
  const withoutComments = sqlText.replace(/--.*$/gm, '');
  const pattern = /create\s+table\s+(?:if\s+not\s+exists\s+)?(?:"?public"?\.)?"?(\w+)"?/gi;
  return [...withoutComments.matchAll(pattern)].map((match) => match[1]!);
}

/**
 * Applies every pending .sql file in name order, one transaction per file. `baseline` ("0004") records
 * the files up to and including that prefix as applied without running them, for a database whose
 * schema existed before this runner; it refuses when a table those files create is missing. Skipped files are those already recorded or just baselined.
 */
export async function runMigrations(input: {
  databaseUrl: string;
  dir: string;
  baseline?: string;
}): Promise<{ applied: string[]; skipped: string[] }> {
  const files = readMigrationFiles(input.dir);
  const { baseline } = input;
  const baselineIndex =
    baseline === undefined ? -1 : files.findIndex((file) => file.name.startsWith(`${baseline}_`));
  if (baseline !== undefined && baselineIndex === -1) {
    throw new Error(`No migration file matches baseline "${baseline}".`);
  }

  // Unnamed statements only, so a transaction-mode pooler works too.
  const sql = postgres(input.databaseUrl, { max: 1, prepare: false, onnotice: () => {} });
  const applied: string[] = [];
  const skipped: string[] = [];
  try {
    const recorded = await sql.begin(async (tx) => {
      await tx`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY})`;
      if (baselineIndex >= 0) {
        const expected = files.slice(0, baselineIndex + 1).flatMap((file) => createdTables(file.content));
        const rows = await tx<{ tablename: string }[]>`
          SELECT tablename FROM pg_tables WHERE schemaname = 'public'`;
        const existing = new Set(rows.map((row) => row.tablename));
        const missing = expected.filter((name) => !existing.has(name));
        if (missing.length > 0) {
          throw new Error(`Baseline "${baseline}" refused, these tables do not exist: ${missing.join(', ')}`);
        }
      }
      await tx`
        CREATE TABLE IF NOT EXISTS public.schema_migrations (
          name text PRIMARY KEY,
          checksum text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )`;
      await tx`ALTER TABLE public.schema_migrations ENABLE ROW LEVEL SECURITY`;
      return tx<{ name: string; checksum: string }[]>`SELECT name, checksum FROM public.schema_migrations`;
    });
    const checksums = new Map(recorded.map((row) => [row.name, row.checksum]));
    for (const file of files) {
      const known = checksums.get(file.name);
      if (known !== undefined && known !== file.checksum) throw new MigrationChecksumError(file.name);
    }

    for (const [index, file] of files.entries()) {
      const ran = await sql.begin(async (tx) => {
        await tx`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_KEY})`;
        // Read again under the lock: another runner may have applied this file in the meantime.
        const [row] = await tx<{ checksum: string }[]>`
          SELECT checksum FROM public.schema_migrations WHERE name = ${file.name}`;
        if (row) {
          if (row.checksum !== file.checksum) throw new MigrationChecksumError(file.name);
          return false;
        }
        const run = index > baselineIndex;
        if (run) {
          try {
            await tx.unsafe(file.content);
          } catch (error) {
            throw new Error(`${file.name} failed and was rolled back: ${(error as Error).message}`, {
              cause: error,
            });
          }
        }
        await tx`
          INSERT INTO public.schema_migrations (name, checksum) VALUES (${file.name}, ${file.checksum})`;
        return run;
      });
      (ran ? applied : skipped).push(file.name);
    }
    return { applied, skipped };
  } finally {
    await sql.end();
  }
}

export function parseCliArgs(args: string[]): {
  target: MigrationTarget;
  confirm?: string;
  baseline?: string;
} {
  const { values } = parseArgs({
    args,
    options: {
      target: { type: 'string' },
      confirm: { type: 'string' },
      baseline: { type: 'string' },
    },
  });
  if (!MIGRATION_TARGETS.includes(values.target as MigrationTarget)) {
    throw new Error(`--target must be one of: ${MIGRATION_TARGETS.join(', ')}.`);
  }
  return { ...values, target: values.target as MigrationTarget };
}

/** Removes the URL and the password, in plain and percent-encoded form, from a message. */
export function redactSecrets(message: string, databaseUrl: string): string {
  const secrets = [databaseUrl];
  try {
    const { password } = readConnectionTarget(databaseUrl);
    secrets.push(password, encodeURIComponent(password));
  } catch {
    // An unreadable URL has no password to look for; the URL itself is still removed.
  }
  return secrets
    .filter((secret) => secret.length > 0)
    .reduce((text, secret) => text.replaceAll(secret, '[redacted]'), message)
    .replace(/postgres(?:ql)?:\/\/\S+/gi, '[redacted]');
}

export function isMainModule(moduleUrl: string): boolean {
  const entry = process.argv[1];
  return Boolean(entry) && pathToFileURL(fs.realpathSync(entry!)).href === moduleUrl;
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL ?? '';
  try {
    const { target, confirm, baseline } = parseCliArgs(process.argv.slice(2));
    assertMigrationAllowed({ target, databaseUrl, confirm });
    const result = await runMigrations({ databaseUrl, dir: MIGRATIONS_DIR, baseline });
    console.log(`Target: ${target}`);
    console.log(`Applied: ${result.applied.join(', ') || 'none'}`);
    console.log(`Skipped: ${result.skipped.join(', ') || 'none'}`);
  } catch (error) {
    console.error(`Migration stopped: ${redactSecrets((error as Error).message, databaseUrl)}`);
    process.exitCode = 1;
  }
}

if (isMainModule(import.meta.url)) void main();
