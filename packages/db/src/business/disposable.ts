import { isLocalDatabase, readConnectionTarget } from '../connection-target';

/**
 * Tests drop the whole schema, so they may only touch a local database whose name ends in _test, or in
 * a longer ending when a suite has a database of its own. Opens no connection.
 */
export function assertDisposableDatabase(databaseUrl: string, ending: `${string}_test` = '_test'): void {
  if (!isLocalDatabase(databaseUrl) || !readConnectionTarget(databaseUrl).database.endsWith(ending)) {
    throw new Error(`Tests need a database on localhost whose name ends in ${ending}.`);
  }
}
