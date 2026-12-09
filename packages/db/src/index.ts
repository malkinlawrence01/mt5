/**
 * Database package entry point.
 *
 * Exports the Database interface, the SQLite implementation (working locally
 * without external credentials and without any native build toolchain), and a
 * factory that selects the driver via the DB_DRIVER environment variable
 * (sqlite | postgres).
 *
 * The PostgreSQL/Supabase adapter is implemented in postgres.ts and is
 * selected when DB_DRIVER=postgres or DB_DRIVER=postgresql.
 */

export type { Database, IDatabase } from './database.js';
export { SQLiteDatabase } from './sqlite.js';
export { PostgresDatabase } from './postgres.js';

import { SQLiteDatabase } from './sqlite.js';
import { PostgresDatabase } from './postgres.js';
import type { Database as IDatabase } from './database.js';

export function createDatabase(dbPath?: string): IDatabase {
  const driver = (process.env.DB_DRIVER || 'sqlite').toLowerCase();

  if (driver === 'postgres' || driver === 'postgresql') {
    return new PostgresDatabase(dbPath);
  }

  const resolvedPath = dbPath || process.env.DB_PATH || './data/mt5-demo.sqlite';
  return new SQLiteDatabase(resolvedPath);
}
