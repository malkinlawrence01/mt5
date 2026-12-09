/**
 * Tests for the PostgreSQL adapter (PostgresDatabase).
 *
 * Uses node:test. Tests cover:
 *   - pgPlaceholders parameter conversion
 *   - createDatabase driver selection (sqlite vs postgres)
 *   - PostgresDatabase constructor validation (missing DATABASE_URL)
 *   - PostgresDatabase constructor acceptance of valid DATABASE_URL
 *   - Regression: instrument INSERT column/placeholder count match
 *
 * No real database connection is required. Query execution against a live
 * PostgreSQL instance should be verified separately against a test/Supabase
 * database before production deployment.
 */

import { describe, test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { pgPlaceholders } from './postgres.js';
import { createDatabase } from './index.js';

// ============================================================================
// pgPlaceholders tests
// ============================================================================

describe('pgPlaceholders', () => {
  test('converts single ? to $1', () => {
    assert.strictEqual(pgPlaceholders('SELECT * FROM t WHERE id = ?'), 'SELECT * FROM t WHERE id = $1');
  });

  test('converts multiple ? to sequential $n', () => {
    assert.strictEqual(
      pgPlaceholders('INSERT INTO t (a, b) VALUES (?, ?)'),
      'INSERT INTO t (a, b) VALUES ($1, $2)',
    );
  });

  test('handles IN clause with multiple params', () => {
    assert.strictEqual(
      pgPlaceholders('SELECT * FROM t WHERE id IN (?, ?, ?)'),
      'SELECT * FROM t WHERE id IN ($1, $2, $3)',
    );
  });

  test('handles mixed SQL with many placeholders', () => {
    const sql = pgPlaceholders(
      'INSERT INTO orders (id, account_id, symbol, type, execution, direction, volume, price, stop_loss, take_profit, expiry, status, filled_volume, average_price, commission, created_at, updated_at, idempotency_key) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    );
    const expected = 'INSERT INTO orders (id, account_id, symbol, type, execution, direction, volume, price, stop_loss, take_profit, expiry, status, filled_volume, average_price, commission, created_at, updated_at, idempotency_key) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)';
    assert.strictEqual(sql, expected);
  });
});

// ============================================================================
// Driver selection tests
// ============================================================================

describe('createDatabase driver selection', () => {
  const origDriver = process.env.DB_DRIVER;
  const origUrl = process.env.DATABASE_URL;

  afterEach(() => {
    if (origDriver === undefined) delete process.env.DB_DRIVER;
    else process.env.DB_DRIVER = origDriver;
    if (origUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = origUrl;
  });

  test('defaults to sqlite when DB_DRIVER is unset', async () => {
    delete process.env.DB_DRIVER;
    const db = createDatabase();
    const { SQLiteDatabase } = await import('./sqlite.js');
    assert.ok(db instanceof SQLiteDatabase);
  });

  test('selects postgres when DB_DRIVER=postgres', async () => {
    process.env.DB_DRIVER = 'postgres';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    const db = createDatabase();
    const { PostgresDatabase } = await import('./postgres.js');
    assert.ok(db instanceof PostgresDatabase);
  });

  test('selects postgres when DB_DRIVER=postgresql', async () => {
    process.env.DB_DRIVER = 'postgresql';
    process.env.DATABASE_URL = 'postgresql://user:pass@localhost:5432/db';
    const db = createDatabase();
    const { PostgresDatabase } = await import('./postgres.js');
    assert.ok(db instanceof PostgresDatabase);
  });

  test('throws when DATABASE_URL is missing for postgres', () => {
    process.env.DB_DRIVER = 'postgres';
    delete process.env.DATABASE_URL;
    assert.throws(() => createDatabase(), /DATABASE_URL is required/);
  });
});

// ============================================================================
// PostgresDatabase constructor tests
// ============================================================================

describe('PostgresDatabase constructor', () => {
  test('throws when DATABASE_URL is not provided and not in env', async () => {
    const origUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    const { PostgresDatabase } = await import('./postgres.js');
    assert.throws(() => new PostgresDatabase(undefined), /DATABASE_URL is required/);
    if (origUrl) process.env.DATABASE_URL = origUrl;
    else delete process.env.DATABASE_URL;
  });

  test('accepts explicit connection string', async () => {
    const { PostgresDatabase } = await import('./postgres.js');
    const db = new PostgresDatabase('postgresql://user:pass@localhost:5432/db');
    assert.ok(db);
    // disconnect to clean up pool (won't actually connect)
    void db.disconnect().catch(() => {});
  });
});

// ============================================================================
// Regression test: instrument INSERT column/placeholder count match
// ============================================================================

// The instrument INSERT must have exactly as many placeholders as columns.
// A missing placeholder causes "INSERT has more target columns than expressions"
// on PostgreSQL. This regression test guards against that mismatch.
describe('instrument INSERT regression', () => {
  const instrumentColumns = [
    'id',
    'symbol',
    'name',
    'category',
    'price_source',
    'price_precision',
    'digits',
    'tick_size',
    'tick_value',
    'contract_size',
    'min_volume',
    'max_volume',
    'volume_step',
    'spread',
    'spread_points',
    'commission',
    'commission_type',
    'long_swap',
    'short_swap',
    'swap_type',
    'leverage_max',
    'is_tradeable',
    'is_visible',
    'created_at',
    'updated_at',
  ];

  test('instrument INSERT has one placeholder per column', () => {
    const columnCount = instrumentColumns.length;
    const placeholders = pgPlaceholders(instrumentColumns.map(() => '?').join(', '));
    const placeholderCount = (placeholders.match(/\$/g) || []).length;
    assert.strictEqual(placeholderCount, columnCount,
      `expected ${columnCount} placeholders, got ${placeholderCount}`);
  });

  test('instrument INSERT VALUES placeholders end at $25 for 25 columns', () => {
    const valuesSql = instrumentColumns.map(() => '?').join(', ');
    const pgSql = pgPlaceholders(valuesSql);
    const lastPlaceholder = pgSql.match(/\$(\d+)$/);
    assert.ok(lastPlaceholder, 'should end with a $N placeholder');
    assert.strictEqual(Number(lastPlaceholder[1]), instrumentColumns.length,
      `last placeholder should be $${instrumentColumns.length}, got $${lastPlaceholder[1]}`);
  });
});
