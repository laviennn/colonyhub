import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MIGRATIONS_DIR, runMigrations } from '../migrate';

/** Applies the migrations up to and including that number, such as "0004", and none after it. */
export async function migrateThrough(databaseUrl: string, last: string): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'colonyhub-migrations-'));
  try {
    for (const file of fs.readdirSync(MIGRATIONS_DIR)) {
      if (file.endsWith('.sql') && file.slice(0, 4) <= last) {
        fs.copyFileSync(path.join(MIGRATIONS_DIR, file), path.join(dir, file));
      }
    }
    await runMigrations({ databaseUrl, dir });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}
