import postgres from 'postgres';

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
