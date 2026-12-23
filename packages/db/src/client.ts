import { attachDatabasePool } from '@vercel/functions';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema';

type DbInstance = ReturnType<typeof drizzle<typeof schema, Pool>>;

let cachedDb: DbInstance | null = null;

export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

/**
 * Supabase's session pooler gives every connection of every server instance a place of its own, and has
 * only 15. Its transaction pooler, on port 6543 of the same host, lends one out per transaction instead,
 * so many instances fit. It cannot take several queries at once on one connection, which postgres.js
 * always sends: queries then hang or get each other's rows. The app therefore uses node-postgres.
 */
export function appDatabaseUrl(url: string): string {
  let target: URL;
  try {
    target = new URL(url);
  } catch {
    return url; // The driver reports a wrong address itself.
  }
  if (!target.hostname.endsWith('.pooler.supabase.com')) return url;
  target.port = '6543';
  return target.toString();
}

export function getPostgresDb(): DbInstance {
  if (cachedDb) return cachedDb;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not configured');
  }
  const pool = new Pool({
    connectionString: appDatabaseUrl(url),
    max: 5,
    idleTimeoutMillis: 5_000,
    connectionTimeoutMillis: 10_000,
    keepAlive: true,
  });
  // A connection that drops while idle is replaced by the pool; without a listener it would end the process.
  pool.on('error', (error) => {
    console.error(`[db] ${JSON.stringify({ event: 'idle_connection_lost', name: error.name })}`);
  });
  // Vercel freezes an idle instance, which leaves dead connections behind: close them before that.
  attachDatabasePool(pool);
  cachedDb = drizzle(pool, { schema });
  return cachedDb;
}
