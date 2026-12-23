import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

type DbInstance = ReturnType<typeof drizzle<typeof schema>>;

let cachedDb: DbInstance | null = null;

export function hasDatabaseUrl(): boolean {
  return Boolean(process.env.DATABASE_URL && process.env.DATABASE_URL.trim().length > 0);
}

/**
 * Supabase's session pooler gives every connection of every server instance a place of its own, and has
 * only 15. Its transaction pooler, on port 6543 of the same host, lends one out per transaction instead,
 * so many instances fit. It cannot keep named prepared statements, hence `prepare: false`.
 */
export function poolerOptions(url: string): { port?: number; prepare?: boolean } {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    return {}; // The driver reports a wrong address itself.
  }
  return host.endsWith('.pooler.supabase.com') ? { port: 6543, prepare: false } : {};
}

export function getPostgresDb(): DbInstance {
  if (cachedDb) return cachedDb;
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error('DATABASE_URL is not configured');
  }
  const sql = postgres(url, {
    max: 5,
    idle_timeout: 20,
    connect_timeout: 10,
    ...poolerOptions(url),
  });
  cachedDb = drizzle(sql, { schema });
  return cachedDb;
}
