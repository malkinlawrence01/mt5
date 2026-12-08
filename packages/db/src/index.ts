/**
 * Database package entry point.
 *
 * Exports the Database interface, the SQLite implementation (working locally
 * without external credentials and without any native build toolchain), and a
 * factory that selects the driver via the DB_DRIVER environment variable
 * (sqlite | postgres).
 *
 * A PostgreSQL/Supabase adapter is not bundled because no credentials are
 * present in this environment; it can be added by implementing the same
 * `Database` interface.
 */

export type { Database, IDatabase } from './database.js';
export { SQLiteDatabase } from './sqlite.js';

import { SQLiteDatabase } from './sqlite.js';
import type { Database as IDatabase } from './database.js';

export function createDatabase(dbPath?: string): IDatabase {
  const driver = (process.env.DB_DRIVER || 'sqlite').toLowerCase();

  if (driver === 'postgres' || driver === 'postgresql') {
    throw new Error(
      'postgres driver requested but @mt5/db postgres adapter is not implemented. ' +
        'Set DB_DRIVER=sqlite or implement a postgres adapter against the Database interface.',
    );
  }

  const resolvedPath = dbPath || process.env.DB_PATH || './data/mt5-demo.sqlite';
  return new SQLiteDatabase(resolvedPath);
}
