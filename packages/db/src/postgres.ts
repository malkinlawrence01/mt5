/**
 * PostgreSQL database implementation backed by node-postgres (pg).
 *
 * Implements the same Database interface as SQLiteDatabase so the backend
 * can switch drivers via the DB_DRIVER environment variable.
 *
 * All financial mutations run inside transactions (BEGIN/COMMIT). Idempotency
 * keys are enforced on orders to prevent duplicate execution. Connection
 * pooling is used for concurrent request handling on Render.
 */

import { Pool } from 'pg';
import type { PoolClient, QueryResult } from 'pg';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import type {
  DemoAccount, CreateAccountInput, Instrument, Tick, Candle, Order,
  PlaceOrderInput, Position, ModifyPositionInput, ClosePositionInput, Deal,
  TradeHistoryFilters, LedgerEntry, Notification,
  AdminAuditLog, InstrumentSpecificationInput, PaginatedResponse, AccountSettings,
  Timeframe, OrderType, OrderExecution, OrderDirection, OrderStatus,
  PositionStatus, AccountType, AccountStatus, InstrumentCategory, LedgerType, UserRole, ChartType, PriceSource,
  User, Profile,
} from '@mt5/shared';
import type { Database as IDatabase } from './database.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const NOW = () => Date.now();

function generateId(): string {
  return (globalThis as any).crypto?.randomUUID ? (globalThis as any).crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
}

/**
 * Convert SQLite-style `?` placeholders to PostgreSQL `$1`, `$2`, etc.
 * Every `?` in the SQL is treated as a parameter placeholder.
 */
export function pgPlaceholders(sql: string): string {
  let index = 1;
  return sql.replace(/\?/g, () => `$${index++}`);
}

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

function listMigrationFiles(): string[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

function readMigration(file: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
}

// ============ row mappers ============

function toAccount(row: Record<string, unknown> | undefined): DemoAccount | null {
  if (!row) return null;
  return {
    id: String(row.id), userId: String(row.user_id), name: String(row.name), login: String(row.login),
    server: String(row.server), type: String(row.type) as AccountType, status: String(row.status) as AccountStatus,
    currency: String(row.currency), leverage: Number(row.leverage), balance: Number(row.balance),
    credit: Number(row.credit), equity: Number(row.equity), usedMargin: Number(row.used_margin),
    freeMargin: Number(row.free_margin), marginLevel: row.margin_level == null ? null : Number(row.margin_level),
    floatingPL: Number(row.floating_pl), realisedPL: Number(row.realised_pl), maxVolume: Number(row.max_volume),
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    lastTradeAt: row.last_trade_at == null ? null : Number(row.last_trade_at),
  };
}

function toInstrument(row: Record<string, unknown> | undefined): Instrument | null {
  if (!row) return null;
  return {
    id: String(row.id), symbol: String(row.symbol), name: String(row.name), category: String(row.category) as InstrumentCategory,
    baseCurrency: row.base_currency == null ? undefined : String(row.base_currency),
    quoteCurrency: row.quote_currency == null ? undefined : String(row.quote_currency),
    description: row.description == null ? undefined : String(row.description),
    priceSource: String(row.price_source) as PriceSource, providerId: row.provider_id == null ? undefined : String(row.provider_id),
    pricePrecision: Number(row.price_precision), digits: Number(row.digits), tickSize: Number(row.tick_size),
    tickValue: Number(row.tick_value), contractSize: Number(row.contract_size), minVolume: Number(row.min_volume),
    maxVolume: Number(row.max_volume), volumeStep: Number(row.volume_step), spread: Number(row.spread),
    spreadPoints: Number(row.spread_points), commission: Number(row.commission),
    commissionType: String(row.commission_type) as 'per_lot' | 'per_trade' | 'none', longSwap: Number(row.long_swap), shortSwap: Number(row.short_swap),
    swapType: String(row.swap_type) as 'none' | 'points' | 'percent', leverageMax: Number(row.leverage_max),
    isTradeable: Boolean(row.is_tradeable), isVisible: Boolean(row.is_visible),
    lastBid: row.last_bid == null ? undefined : Number(row.last_bid),
    lastAsk: row.last_ask == null ? undefined : Number(row.last_ask),
    lastSpread: row.last_spread == null ? undefined : Number(row.last_spread),
    lastUpdate: row.last_update == null ? undefined : Number(row.last_update),
    dailyChange: row.daily_change == null ? undefined : Number(row.daily_change),
    dailyChangePercent: row.daily_change_percent == null ? undefined : Number(row.daily_change_percent),
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  };
}

function toOrder(row: Record<string, unknown> | undefined): Order | null {
  if (!row) return null;
  return {
    id: String(row.id), accountId: String(row.account_id), symbol: String(row.symbol), type: String(row.type) as OrderType,
    execution: String(row.execution) as OrderExecution, direction: String(row.direction) as OrderDirection, volume: Number(row.volume), price: Number(row.price),
    stopLoss: row.stop_loss == null ? undefined : Number(row.stop_loss), takeProfit: row.take_profit == null ? undefined : Number(row.take_profit),
    expiry: row.expiry == null ? undefined : Number(row.expiry), status: String(row.status) as OrderStatus,
    filledVolume: Number(row.filled_volume), averagePrice: row.average_price == null ? undefined : Number(row.average_price),
    commission: Number(row.commission), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    activatedAt: row.activated_at == null ? undefined : Number(row.activated_at),
    closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
    idempotencyKey: row.idempotency_key == null ? undefined : String(row.idempotency_key),
  };
}

function toPosition(row: Record<string, unknown> | undefined): Position | null {
  if (!row) return null;
  return {
    id: String(row.id), accountId: String(row.account_id), symbol: String(row.symbol), direction: String(row.direction) as OrderDirection,
    volume: Number(row.volume), openPrice: Number(row.open_price), currentPrice: Number(row.current_price),
    stopLoss: row.stop_loss == null ? undefined : Number(row.stop_loss), takeProfit: row.take_profit == null ? undefined : Number(row.take_profit),
    profit: Number(row.profit), commission: Number(row.commission), swap: Number(row.swap), usedMargin: Number(row.used_margin),
    status: String(row.status) as PositionStatus, openedAt: Number(row.opened_at), updatedAt: Number(row.updated_at),
    closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
    closePrice: row.close_price == null ? undefined : Number(row.close_price),
    closeProfit: row.close_profit == null ? undefined : Number(row.close_profit),
  };
}

function toDeal(row: Record<string, unknown> | undefined): Deal | null {
  if (!row) return null;
  return {
    id: String(row.id), accountId: String(row.account_id),
    positionId: row.position_id == null ? undefined : String(row.position_id),
    orderId: row.order_id == null ? undefined : String(row.order_id), symbol: String(row.symbol),
    direction: String(row.direction) as OrderDirection, entryPrice: Number(row.entry_price),
    exitPrice: row.exit_price == null ? undefined : Number(row.exit_price), volume: Number(row.volume),
    profit: Number(row.profit), commission: Number(row.commission), swap: Number(row.swap),
    openedAt: Number(row.opened_at), closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
    type: String(row.type) as 'buy' | 'sell' | 'balance' | 'credit' | 'commission' | 'swap',
  };
}

function toLedger(row: Record<string, unknown> | undefined): LedgerEntry | null {
  if (!row) return null;
  return {
    id: String(row.id), accountId: String(row.account_id), type: String(row.type) as LedgerType, amount: Number(row.amount),
    balanceAfter: Number(row.balance_after), description: String(row.description),
    referenceId: row.reference_id == null ? undefined : String(row.reference_id),
    createdBy: row.created_by == null ? undefined : String(row.created_by),
    reason: row.reason == null ? undefined : String(row.reason), createdAt: Number(row.created_at),
  };
}

function toNotification(row: Record<string, unknown> | undefined): Notification | null {
  if (!row) return null;
  return {
    id: String(row.id), userId: String(row.user_id),
    accountId: row.account_id == null ? undefined : String(row.account_id), type: String(row.type),
    title: String(row.title), message: String(row.message), read: Boolean(row.read), createdAt: Number(row.created_at),
  };
}

function toAudit(row: Record<string, unknown> | undefined): AdminAuditLog | null {
  if (!row) return null;
  return {
    id: String(row.id), administratorId: String(row.administrator_id), action: String(row.action),
    targetType: String(row.target_type), targetId: row.target_id == null ? undefined : String(row.target_id),
    details: row.details == null ? {} : (typeof row.details === 'string' ? JSON.parse(row.details) : (row.details as Record<string, unknown>)),
    createdAt: Number(row.created_at),
  };
}

function toUser(row: Record<string, unknown> | undefined): User | null {
  if (!row) return null;
  return {
    id: String(row.id), email: String(row.email),
    fullName: row.full_name == null ? undefined : String(row.full_name), role: String(row.role) as UserRole,
    isActive: Boolean(row.is_active), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  };
}

function toProfile(row: Record<string, unknown> | undefined): Profile | null {
  if (!row) return null;
  return {
    id: String(row.id), userId: String(row.user_id),
    fullName: row.full_name == null ? undefined : String(row.full_name),
    phone: row.phone == null ? undefined : String(row.phone), language: String(row.language),
    theme: String(row.theme) as 'light' | 'dark', notificationsEnabled: Boolean(row.notifications_enabled),
    createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  };
}

function toSettings(row: Record<string, unknown> | undefined): AccountSettings | null {
  if (!row) return null;
  return {
    id: String(row.id), accountId: String(row.account_id), chartType: String(row.chart_type) as ChartType,
    defaultTimeframe: String(row.default_timeframe) as Timeframe, showAskLine: Boolean(row.show_ask_line),
    showVolume: Boolean(row.show_volume), oneClickTrading: Boolean(row.one_click_trading),
    notifications: Boolean(row.notifications), updatedAt: Number(row.updated_at),
  };
}

// ============ PostgreSQL adapter ============

export class PostgresDatabase implements IDatabase {
  private pool: Pool;
  private transactionClient: PoolClient | null = null;
  private transactionDepth = 0;

  constructor(connectionString?: string) {
    const dsn = connectionString || process.env.DATABASE_URL;
    if (!dsn) {
      throw new Error('DATABASE_URL is required when DB_DRIVER=postgres');
    }
    // Supabase session poolers commonly cap a project at 15 clients.
    // Keep each backend instance below that ceiling during rolling deploys,
    // leaving capacity for HTTP requests and the previous instance to drain.
    this.pool = new Pool({ connectionString: dsn, max: 5, idleTimeoutMillis: 30_000, connectionTimeoutMillis: 5_000 });
  }

  // ============ lifecycle ============

  async connect(): Promise<void> {
    // Verify connectivity and ensure meta table exists
    const client = await this.pool.connect();
    try {
      await client.query(`
        CREATE TABLE IF NOT EXISTS _schema_migrations (
          version TEXT PRIMARY KEY,
          applied_at BIGINT NOT NULL
        );
      `);
    } finally {
      client.release();
    }
  }

  async disconnect(): Promise<void> {
    await this.pool.end();
    this.transactionClient = null;
    this.transactionDepth = 0;
  }

  async health(): Promise<{ ok: boolean; driver: string }> {
    try {
      await this.pool.query('SELECT 1');
      return { ok: true, driver: 'postgres' };
    } catch {
      return { ok: false, driver: 'postgres' };
    }
  }

  // ============ helpers ============

  private async query(sql: string, params: unknown[] = []): Promise<QueryResult> {
    const pgSql = pgPlaceholders(sql);
    const client = this.transactionClient || await this.pool.connect();
    try {
      return await client.query(pgSql, params);
    } finally {
      if (!this.transactionClient) {
        client.release();
      }
    }
  }

  private async getRow(sql: string, params: unknown[] = []): Promise<Record<string, unknown> | undefined> {
    const result = await this.query(sql, params);
    return result.rows[0];
  }

  private async getRows(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
    const result = await this.query(sql, params);
    return result.rows;
  }

  async transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    this.transactionDepth += 1;
    const isOuter = this.transactionDepth === 1;

    let client: PoolClient;
    if (isOuter) {
      client = await this.pool.connect();
      this.transactionClient = client;
      await client.query('BEGIN');
    } else {
      client = this.transactionClient!;
      await client.query(`SAVEPOINT sp_${this.transactionDepth}`);
    }

    try {
      const result = await fn();
      if (isOuter) {
        await client.query('COMMIT');
      } else {
        await client.query(`RELEASE SAVEPOINT sp_${this.transactionDepth}`);
      }
      return result;
    } catch (e) {
      if (isOuter) {
        await client.query('ROLLBACK').catch(() => {});
      } else {
        await client.query(`ROLLBACK TO SAVEPOINT sp_${this.transactionDepth}`).catch(() => {});
      }
      throw e;
    } finally {
      this.transactionDepth -= 1;
      if (isOuter) {
        this.transactionClient = null;
        client.release();
      }
    }
  }

  // ============ migrations ============

  private alreadyApplied(version: string): boolean {
    // Synchronous check is not possible with async pg; this is called within runMigrations
    // which handles it asynchronously. This method is kept for interface parity but
    // the actual check happens in runMigrations via getRow.
    throw new Error('alreadyApplied should not be called directly; use runMigrations');
  }

  async runMigrations(): Promise<{ applied: number }> {
    const files = listMigrationFiles();
    let applied = 0;

    // Use a single client for all migrations to ensure consistent transactional behavior
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      for (const file of files) {
        const version = file.replace(/\.sql$/, '');
        const existing = await client.query('SELECT 1 FROM _schema_migrations WHERE version = $1', [version]);
        if (existing.rows.length > 0) continue;
        const sql = readMigration(file);
        await client.query(sql);
        await client.query('INSERT INTO _schema_migrations (version, applied_at) VALUES ($1, $2)', [version, NOW()]);
        applied += 1;
      }

      // Application timestamps are Unix milliseconds. PostgreSQL INTEGER is
      // signed 32-bit and overflows for modern epoch-millisecond values.
      // Widen the existing timestamp columns on deployed databases as well as
      // fresh ones; this is idempotent and leaves numeric instrument fields alone.
      const timestampColumns = [
        ['users', 'created_at'], ['users', 'updated_at'],
        ['profiles', 'created_at'], ['profiles', 'updated_at'],
        ['demo_accounts', 'created_at'], ['demo_accounts', 'updated_at'], ['demo_accounts', 'last_trade_at'],
        ['instruments', 'last_update'], ['instruments', 'created_at'], ['instruments', 'updated_at'],
        ['market_providers', 'created_at'], ['market_providers', 'updated_at'],
        ['market_quotes', 'timestamp'], ['candles', 'time'], ['candles', 'created_at'],
        ['orders', 'expiry'], ['orders', 'created_at'], ['orders', 'updated_at'], ['orders', 'activated_at'], ['orders', 'closed_at'],
        ['positions', 'opened_at'], ['positions', 'updated_at'], ['positions', 'closed_at'],
        ['deals', 'opened_at'], ['deals', 'closed_at'],
        ['account_ledger', 'created_at'], ['trade_history', 'opened_at'], ['trade_history', 'closed_at'],
        ['account_settings', 'updated_at'], ['notifications', 'created_at'], ['admin_audit_logs', 'created_at'],
      ] as const;
      for (const [table, column] of timestampColumns) {
        const typeResult = await client.query(
          'SELECT data_type FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 AND column_name = $2',
          [table, column],
        );
        const dataType = typeResult.rows[0]?.data_type;
        if (dataType && dataType !== 'bigint') {
          await client.query(`ALTER TABLE "${table}" ALTER COLUMN "${column}" TYPE BIGINT USING "${column}"::bigint`);
        }
      }

      await client.query('COMMIT');
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
    return { applied };
  }

  // ============ users / profiles ============

  async getUserById(id: string): Promise<User | null> {
    return toUser(await this.getRow('SELECT * FROM users WHERE id = $1', [id]));
  }

  async getUserByEmail(email: string): Promise<User | null> {
    return toUser(await this.getRow('SELECT * FROM users WHERE email = $1', [email]));
  }

  async getUserCredentials(email: string): Promise<{ id: string; email: string; passwordHash: string } | null> {
    const row = await this.getRow('SELECT id, email, password_hash FROM users WHERE email = $1', [email]);
    if (!row) return null;
    return { id: String(row.id), email: String(row.email), passwordHash: String(row.password_hash) };
  }

  async createUser(user: { id: string; email: string; passwordHash: string; fullName?: string }): Promise<User> {
    const id = user.id || generateId();
    const now = NOW();
    await this.query(
      `INSERT INTO users (id, email, password_hash, full_name, role, is_active, created_at, updated_at)
       VALUES ($1, $2, $3, $4, 'user', 1, $5, $6)`,
      [id, user.email, user.passwordHash, user.fullName ?? null, now, now],
    );
    return (await this.getUserById(id))!;
  }

  async updateUser(id: string, patch: Partial<Pick<User, 'fullName' | 'isActive' | 'role'>>): Promise<User | null> {
    const sets: string[] = []; const params: unknown[] = [];
    if (patch.fullName !== undefined) { sets.push('full_name = ?'); params.push(patch.fullName); }
    if (patch.isActive !== undefined) { sets.push('is_active = ?'); params.push(patch.isActive ? 1 : 0); }
    if (patch.role !== undefined) { sets.push('role = ?'); params.push(patch.role); }
    if (sets.length === 0) return (await this.getUserById(id))!;
    sets.push('updated_at = ?'); params.push(NOW(), id);
    await this.query(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
    return (await this.getUserById(id))!;
  }

  async getProfile(userId: string): Promise<Profile | null> {
    return toProfile(await this.getRow('SELECT * FROM profiles WHERE user_id = $1', [userId]));
  }

  async upsertProfile(profile: Partial<Profile> & { userId: string }): Promise<Profile> {
    const existing = await this.getProfile(profile.userId);
    const now = NOW();
    if (existing) {
      const sets: string[] = []; const params: unknown[] = [];
      for (const key of ['fullName', 'phone', 'language', 'theme', 'notificationsEnabled'] as const) {
        if (profile[key] !== undefined) {
          const dbKey = key === 'notificationsEnabled' ? 'notifications_enabled' : key.replace(/([A-Z])/g, '_$1').toLowerCase();
          sets.push(`${dbKey} = ?`);
          params.push(key === 'notificationsEnabled' ? (profile[key] as boolean ? 1 : 0) : profile[key]);
        }
      }
      if (sets.length) {
        sets.push('updated_at = ?'); params.push(now, existing.id);
        await this.query(`UPDATE profiles SET ${sets.join(', ')} WHERE id = ?`, params);
      }
      return (await this.getProfile(existing.id))!;
    }
    const id = generateId();
    await this.query(
      `INSERT INTO profiles (id, user_id, full_name, phone, language, theme, notifications_enabled, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, profile.userId, profile.fullName ?? null, profile.phone ?? null, profile.language ?? 'en', profile.theme ?? 'dark',
        profile.notificationsEnabled !== undefined ? (profile.notificationsEnabled ? 1 : 0) : 1, now, now],
    );
    return (await this.getProfile(id))!;
  }

  // ============ accounts ============

  async getAccount(id: string): Promise<DemoAccount | null> {
    return toAccount(await this.getRow('SELECT * FROM demo_accounts WHERE id = $1', [id]));
  }

  async getAccountByLogin(login: string): Promise<DemoAccount | null> {
    return toAccount(await this.getRow('SELECT * FROM demo_accounts WHERE login = $1', [login]));
  }

  async listAccountsByUser(userId: string): Promise<DemoAccount[]> {
    const rows = await this.getRows('SELECT * FROM demo_accounts WHERE user_id = $1 ORDER BY updated_at DESC', [userId]);
    return rows.map((r) => toAccount(r)!);
  }

  async createAccount(input: CreateAccountInput): Promise<DemoAccount> {
    return this.transaction(() => {
      return this.createAccountTx(input);
    });
  }

  private async createAccountTx(input: CreateAccountInput): Promise<DemoAccount> {
    const id = generateId();
    const login = `MT5${Math.floor(10000000 + Math.random() * 90000000)}`;
    const now = NOW();
    const balance = input.startingBalance ?? 10000;
    const leverage = input.leverage ?? 100;
    const maxVolume = input.maxVolume ?? 100;
    const currency = input.currency ?? 'USD';
    const server = input.server ?? 'DemoServer';
    await this.query(
      `INSERT INTO demo_accounts (id, user_id, name, login, server, type, status, currency, leverage, balance, credit, equity, used_margin, free_margin, margin_level, floating_pl, realised_pl, max_volume, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, 'demo', 'active', $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)`,
      [id, input.userId, input.name, login, server, currency, leverage, balance, 0, balance, 0, balance, null, 0, 0, maxVolume, now, now],
    );
    await this.query(
      `INSERT INTO account_ledger (id, account_id, type, amount, balance_after, description, reference_id, created_by, reason, created_at)
       VALUES ($1, $2, 'deposit', $3, $4, 'Initial demo balance', NULL, NULL, 'account_creation', $5)`,
      [generateId(), id, balance, balance, now],
    );
    return (await this.getAccount(id))!;
  }

  async updateAccount(id: string, patch: Partial<DemoAccount>): Promise<DemoAccount | null> {
    const sets: string[] = []; const params: unknown[] = [];
    const allowed: (keyof DemoAccount)[] = ['name', 'status', 'currency', 'leverage', 'maxVolume'];
    for (const key of allowed) {
      if (patch[key] !== undefined) {
        const dbKey = key === 'maxVolume' ? 'max_volume' : (key as string).replace(/([A-Z])/g, '_$1').toLowerCase();
        sets.push(`${dbKey} = ?`); params.push(patch[key]);
      }
    }
    if (sets.length === 0) return this.getAccount(id);
    sets.push('updated_at = ?'); params.push(NOW(), id);
    await this.query(`UPDATE demo_accounts SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.getAccount(id);
  }

  async setAccountStatus(id: string, status: string): Promise<DemoAccount | null> {
    return this.updateAccount(id, { status: status as any });
  }

  async deleteAccount(id: string): Promise<boolean> {
    const result = await this.query('DELETE FROM demo_accounts WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
  }

  async upsertAccountSnapshot(account: Partial<DemoAccount> & { id: string }): Promise<void> {
    const sets: string[] = []; const params: unknown[] = [];
    const map: Record<string, string> = { balance: 'balance', credit: 'credit', equity: 'equity', usedMargin: 'used_margin',
      freeMargin: 'free_margin', marginLevel: 'margin_level', floatingPL: 'floating_pl', realisedPL: 'realised_pl', lastTradeAt: 'last_trade_at' };
    for (const [key, dbKey] of Object.entries(map)) {
      const v = (account as any)[key];
      if (v !== undefined) { sets.push(`${dbKey} = ?`); params.push(v); }
    }
    if (!sets.length) return;
    sets.push('updated_at = ?'); params.push(NOW(), account.id);
    await this.query(`UPDATE demo_accounts SET ${sets.join(', ')} WHERE id = ?`, params);
  }

  // ============ instruments ============

  async listInstruments(opts?: { category?: string; tradeable?: boolean; visible?: boolean }): Promise<Instrument[]> {
    let sql = 'SELECT * FROM instruments WHERE 1=1'; const params: unknown[] = [];
    if (opts?.category) { sql += ' AND category = ?'; params.push(opts.category); }
    if (opts?.tradeable !== undefined) { sql += ' AND is_tradeable = ?'; params.push(opts.tradeable ? 1 : 0); }
    if (opts?.visible !== undefined) { sql += ' AND is_visible = ?'; params.push(opts.visible ? 1 : 0); }
    sql += ' ORDER BY category, symbol';
    const rows = await this.getRows(sql, params);
    return rows.map((r) => toInstrument(r)!);
  }

  async getInstrument(id: string): Promise<Instrument | null> {
    return toInstrument(await this.getRow('SELECT * FROM instruments WHERE id = $1', [id]));
  }

  async getInstrumentBySymbol(symbol: string): Promise<Instrument | null> {
    return toInstrument(await this.getRow('SELECT * FROM instruments WHERE symbol = $1', [symbol]));
  }

  async createInstrument(input: InstrumentSpecificationInput): Promise<Instrument> {
    const id = generateId(); const now = NOW();
    const precision = input.pricePrecision ?? 5; const digits = input.digits ?? precision;
    const spread = input.spread ?? 10; const minVolume = input.minVolume ?? 0.01;
    const maxVolume = input.maxVolume ?? 100; const volumeStep = input.volumeStep ?? 0.01;
    const contractSize = input.contractSize ?? 100000; const commission = input.commission ?? 0;
    const leverageMax = input.leverageMax ?? 100;
    const tickSize = Math.pow(10, -digits);
    const priceSource = input.priceSource ?? 'simulated';
    const result = await this.query(
      `INSERT INTO instruments (id, symbol, name, category, price_source, price_precision, digits, tick_size, tick_value,
         contract_size, min_volume, max_volume, volume_step, spread, spread_points, commission, commission_type,
         long_swap, short_swap, swap_type, leverage_max, is_tradeable, is_visible, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25)
       RETURNING *`,
      [id, input.symbol, input.name, input.category, priceSource, precision, digits, tickSize, 1,
        contractSize, minVolume, maxVolume, volumeStep, spread, spread, commission, 'none', 0, 0, 'points',
        leverageMax, 1, 1, now, now],
    );
    return toInstrument(result.rows[0])!;
  }

  async updateInstrument(id: string, patch: Partial<Instrument>): Promise<Instrument | null> {
    const sets: string[] = []; const params: unknown[] = [];
    const map: Record<string, string> = { name: 'name', category: 'category', priceSource: 'price_source', providerId: 'provider_id',
      pricePrecision: 'price_precision', digits: 'digits', tickSize: 'tick_size', tickValue: 'tick_value',
      contractSize: 'contract_size', minVolume: 'min_volume', maxVolume: 'max_volume', volumeStep: 'volume_step',
      spread: 'spread', spreadPoints: 'spread_points', commission: 'commission', commissionType: 'commission_type',
      longSwap: 'long_swap', shortSwap: 'short_swap', swapType: 'swap_type', leverageMax: 'leverage_max',
      isTradeable: 'is_tradeable', isVisible: 'is_visible', description: 'description', baseCurrency: 'base_currency',
      quoteCurrency: 'quote_currency' };
    for (const [key, dbKey] of Object.entries(map)) {
      const v = (patch as any)[key];
      if (v !== undefined) { sets.push(`${dbKey} = ?`); params.push(key === 'isTradeable' || key === 'isVisible' ? (v ? 1 : 0) : v); }
    }
    if (sets.length === 0) return this.getInstrument(id);
    sets.push('updated_at = ?'); params.push(NOW(), id);
    await this.query(`UPDATE instruments SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.getInstrument(id);
  }

  async setInstrumentPriceSource(id: string, source: string, providerId?: string): Promise<Instrument | null> {
    return this.updateInstrument(id, { priceSource: source as any, providerId: providerId ?? undefined });
  }

  async deleteInstrument(id: string): Promise<boolean> {
    const result = await this.query('DELETE FROM instruments WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
  }

  // ============ market data ============

  async upsertTick(tick: Tick): Promise<void> {
    const now = NOW();
    await this.query(
      `INSERT INTO market_quotes (id, symbol, bid, ask, spread, timestamp, source)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [generateId(), tick.symbol, tick.bid, tick.ask, tick.spread, tick.timestamp, tick.source],
    );
    const inst = await this.getInstrumentBySymbol(tick.symbol);
    if (inst) {
      const dailyChange = inst.lastBid == null ? 0 : tick.bid - inst.lastBid;
      const dailyChangePercent = inst.lastBid == null || inst.lastBid === 0 ? 0 : (dailyChange / inst.lastBid) * 100;
      await this.query(
        `UPDATE instruments SET last_bid = $1, last_ask = $2, last_spread = $3, last_update = $4, daily_change = $5, daily_change_percent = $6, updated_at = $7 WHERE id = $8`,
        [tick.bid, tick.ask, tick.spread, tick.timestamp, dailyChange, dailyChangePercent, now, inst.id],
      );
    }
  }

  async getLatestTick(symbol: string): Promise<Tick | null> {
    const row = await this.getRow('SELECT * FROM market_quotes WHERE symbol = $1 ORDER BY timestamp DESC LIMIT 1', [symbol]);
    if (!row) return null;
    return { symbol: String(row.symbol), bid: Number(row.bid), ask: Number(row.ask), spread: Number(row.spread), timestamp: Number(row.timestamp), source: String(row.source) as PriceSource };
  }

  async getLatestTicks(symbols: string[]): Promise<Map<string, Tick>> {
    const map = new Map<string, Tick>();
    if (symbols.length === 0) return map;
    const placeholders = symbols.map(() => '?').join(',');
    const rows = await this.getRows(
      `SELECT mq.* FROM market_quotes mq
       INNER JOIN (SELECT symbol, MAX(timestamp) AS max_ts FROM market_quotes WHERE symbol IN (${placeholders}) GROUP BY symbol) latest
       ON mq.symbol = latest.symbol AND mq.timestamp = latest.max_ts`, symbols);
    for (const row of rows) map.set(String(row.symbol), { symbol: String(row.symbol), bid: Number(row.bid), ask: Number(row.ask), spread: Number(row.spread), timestamp: Number(row.timestamp), source: String(row.source) as PriceSource });
    return map;
  }

  async upsertCandle(candle: Candle): Promise<void> {
    await this.query(
      `INSERT INTO candles (id, symbol, timeframe, open, high, low, close, volume, time, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (symbol, timeframe, time) DO UPDATE SET
         open = EXCLUDED.open, high = EXCLUDED.high, low = EXCLUDED.low, close = EXCLUDED.close, volume = EXCLUDED.volume, created_at = EXCLUDED.created_at`,
      [generateId(), candle.symbol, candle.timeframe, candle.open, candle.high, candle.low, candle.close, candle.volume, candle.time, NOW()],
    );
  }

  async getCandles(symbol: string, timeframe: string, from: number, to: number, limit?: number): Promise<Candle[]> {
    let sql = `SELECT * FROM candles WHERE symbol = $1 AND timeframe = $2 AND time >= $3 AND time <= $4 ORDER BY time ASC`;
    const params: unknown[] = [symbol, timeframe, from, to];
    if (limit) { sql += ' LIMIT ?'; params.push(limit); }
    const rows = await this.getRows(sql, params);
    return rows.map((r) => ({ symbol: String(r.symbol), timeframe: String(r.timeframe) as Timeframe, open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume), time: Number(r.time) }));
  }

  async getLatestCandle(symbol: string, timeframe: string): Promise<Candle | null> {
    const row = await this.getRow('SELECT * FROM candles WHERE symbol = $1 AND timeframe = $2 ORDER BY time DESC LIMIT 1', [symbol, timeframe]);
    if (!row) return null;
    return { symbol: String(row.symbol), timeframe: String(row.timeframe) as Timeframe, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), time: Number(row.time) };
  }

  // ============ orders ============

  async createOrder(order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Order> {
    return this.transaction(() => {
      return this.createOrderTx(order);
    });
  }

  private async createOrderTx(order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Order> {
    const id = order.id || generateId();
    const now = NOW();
    if (order.idempotencyKey) {
      const existing = await this.getRow('SELECT id FROM orders WHERE idempotency_key = $1 AND account_id = $2', [order.idempotencyKey, order.accountId]);
      if (existing) return (await this.getOrder(String(existing.id)))!;
    }
    await this.query(
      `INSERT INTO orders (id, account_id, symbol, type, execution, direction, volume, price, stop_loss, take_profit, expiry,
         status, filled_volume, average_price, commission, created_at, updated_at, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'new', 0, NULL, 0, $12, $13, $14)`,
      [id, order.accountId, order.symbol, order.type, order.execution, order.direction, order.volume, order.price,
        order.stopLoss ?? null, order.takeProfit ?? null, order.expiry ?? null, now, now, order.idempotencyKey ?? null],
    );
    return (await this.getOrder(id))!;
  }

  async getOrder(id: string): Promise<Order | null> {
    return toOrder(await this.getRow('SELECT * FROM orders WHERE id = $1', [id]));
  }

  async getOrdersByAccount(accountId: string, filters?: { status?: string; symbol?: string; limit?: number }): Promise<Order[]> {
    let sql = 'SELECT * FROM orders WHERE account_id = $1'; const params: unknown[] = [accountId];
    let paramIndex = 2;
    if (filters?.status) { sql += ` AND status = $${paramIndex}`; params.push(filters.status); paramIndex += 1; }
    if (filters?.symbol) { sql += ` AND symbol = $${paramIndex}`; params.push(filters.symbol); paramIndex += 1; }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ` LIMIT $${paramIndex}`; params.push(filters.limit); }
    const rows = await this.getRows(sql, params);
    return rows.map((r) => toOrder(r)!);
  }

  async updateOrder(id: string, patch: Partial<Order>): Promise<Order | null> {
    const sets: string[] = []; const params: unknown[] = [];
    const map: Record<string, string> = { status: 'status', execution: 'execution', direction: 'direction', volume: 'volume', price: 'price',
      stopLoss: 'stop_loss', takeProfit: 'take_profit', expiry: 'expiry', filledVolume: 'filled_volume',
      averagePrice: 'average_price', commission: 'commission', activatedAt: 'activated_at', closedAt: 'closed_at' };
    for (const [key, dbKey] of Object.entries(map)) {
      const v = (patch as any)[key];
      if (v !== undefined) { sets.push(`${dbKey} = ?`); params.push(v); }
    }
    if (sets.length === 0) return this.getOrder(id);
    sets.push('updated_at = ?'); params.push(NOW(), id);
    await this.query(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.getOrder(id);
  }

  async deleteOrder(id: string): Promise<boolean> {
    const result = await this.query('DELETE FROM orders WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
  }

  // ============ positions ============

  async createPosition(position: Omit<Position, 'id' | 'openedAt' | 'updatedAt'> & { id?: string }): Promise<Position> {
    return this.transaction(() => {
      return this.createPositionTx(position);
    });
  }

  private async createPositionTx(position: Omit<Position, 'id' | 'openedAt' | 'updatedAt'> & { id?: string }): Promise<Position> {
    const id = position.id || generateId();
    const now = NOW();
    await this.query(
      `INSERT INTO positions (id, account_id, symbol, direction, volume, open_price, current_price, stop_loss, take_profit,
         profit, commission, swap, used_margin, status, opened_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'open', $14, $15)`,
      [id, position.accountId, position.symbol, position.direction, position.volume, position.openPrice,
        position.currentPrice, position.stopLoss ?? null, position.takeProfit ?? null, position.profit,
        position.commission, position.swap, position.usedMargin, now, now],
    );
    return (await this.getPosition(id))!;
  }

  async getPosition(id: string): Promise<Position | null> {
    return toPosition(await this.getRow('SELECT * FROM positions WHERE id = $1', [id]));
  }

  async getPositionsByAccount(accountId: string, filters?: { status?: string; symbol?: string }): Promise<Position[]> {
    // Keep SQL account-scoped and apply optional enum-like filters after row
    // mapping to avoid placeholder inference issues across SQLite/PostgreSQL.
    const rows = await this.getRows(
      'SELECT * FROM positions WHERE account_id = $1 ORDER BY opened_at DESC',
      [accountId],
    );
    return rows
      .map((row) => toPosition(row)!)
      .filter((position) => (!filters?.status || position.status === filters.status)
        && (!filters?.symbol || position.symbol === filters.symbol));
  }

  async updatePosition(id: string, patch: Partial<Position>): Promise<Position | null> {
    const sets: string[] = []; const params: unknown[] = [];
    const map: Record<string, string> = { currentPrice: 'current_price', stopLoss: 'stop_loss', takeProfit: 'take_profit', profit: 'profit', usedMargin: 'used_margin', status: 'status' };
    for (const [key, dbKey] of Object.entries(map)) {
      const v = (patch as any)[key];
      if (v !== undefined) { sets.push(`${dbKey} = ?`); params.push(v); }
    }
    if (sets.length === 0) return this.getPosition(id);
    sets.push('updated_at = ?'); params.push(NOW(), id);
    await this.query(`UPDATE positions SET ${sets.join(', ')} WHERE id = ?`, params);
    return this.getPosition(id);
  }

  async closePosition(id: string, patch: { closePrice: number; closeProfit: number; commission: number; swap: number }): Promise<Position | null> {
    const pos = await this.getPosition(id);
    if (!pos) return null;
    const now = NOW();
    await this.query(
      `UPDATE positions SET status = 'closed', current_price = $1, close_price = $2, close_profit = $3, profit = $4,
         commission = $5, swap = $6, updated_at = $7, closed_at = $8 WHERE id = $9`,
      [patch.closePrice, patch.closePrice, patch.closeProfit, patch.closeProfit, patch.commission, patch.swap, now, now, id],
    );
    return this.getPosition(id);
  }

  // ============ deals / history ============

  async createDeal(deal: Omit<Deal, 'id'> & { id?: string }): Promise<Deal> {
    const id = deal.id || generateId();
    await this.query(
      `INSERT INTO deals (id, account_id, position_id, order_id, symbol, direction, entry_price, exit_price, volume,
         profit, commission, swap, opened_at, closed_at, type)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)`,
      [id, deal.accountId, deal.positionId ?? null, deal.orderId ?? null, deal.symbol, deal.direction,
        deal.entryPrice, deal.exitPrice ?? null, deal.volume, deal.profit, deal.commission, deal.swap,
        deal.openedAt, deal.closedAt ?? null, deal.type],
    );
    return (await this.getDeal(id))!;
  }

  async getDealsByAccount(accountId: string, filters: TradeHistoryFilters): Promise<PaginatedResponse<Deal>> {
    const { page = 1, pageSize = 50 } = filters;
    let sql = 'SELECT * FROM deals WHERE account_id = $1'; const params: unknown[] = [accountId];
    let paramIndex = 2;
    if (filters.symbol) { sql += ` AND symbol = $${paramIndex}`; params.push(filters.symbol); paramIndex += 1; }
    if (filters.direction) { sql += ` AND direction = $${paramIndex}`; params.push(filters.direction); paramIndex += 1; }
    if (filters.from !== undefined) { sql += ` AND opened_at >= $${paramIndex}`; params.push(filters.from); paramIndex += 1; }
    if (filters.to !== undefined) { sql += ` AND opened_at <= $${paramIndex}`; params.push(filters.to); paramIndex += 1; }
    if (filters.minProfit !== undefined) { sql += ` AND profit >= $${paramIndex}`; params.push(filters.minProfit); paramIndex += 1; }
    if (filters.maxProfit !== undefined) { sql += ` AND profit <= $${paramIndex}`; params.push(filters.maxProfit); paramIndex += 1; }
    const countRow = await this.getRow(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ` ORDER BY opened_at DESC LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`;
    params.push(pageSize, (page - 1) * pageSize);
    const rows = await this.getRows(sql, params);
    return {
      data: rows.map((r) => toDeal(r)!),
      page, pageSize, total, totalPages: Math.ceil(total / pageSize),
    };
  }

  async getDeal(id: string): Promise<Deal | null> {
    return toDeal(await this.getRow('SELECT * FROM deals WHERE id = $1', [id]));
  }

  // ============ ledger ============

  async createLedgerEntry(entry: Omit<LedgerEntry, 'id' | 'createdAt'> & { id?: string }): Promise<LedgerEntry> {
    const id = entry.id || generateId();
    await this.query(
      `INSERT INTO account_ledger (id, account_id, type, amount, balance_after, description, reference_id, created_by, reason, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, entry.accountId, entry.type, entry.amount, entry.balanceAfter, entry.description,
        entry.referenceId ?? null, entry.createdBy ?? null, entry.reason ?? null, NOW()],
    );
    return (await this.getLedgerEntry(id))!;
  }

  async getLedgerEntries(accountId: string, filters?: { limit?: number; from?: number; to?: number }): Promise<LedgerEntry[]> {
    let sql = 'SELECT * FROM account_ledger WHERE account_id = $1'; const params: unknown[] = [accountId];
    if (filters?.from !== undefined) { sql += ' AND created_at >= ?'; params.push(filters.from); }
    if (filters?.to !== undefined) { sql += ' AND created_at <= ?'; params.push(filters.to); }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    const rows = await this.getRows(sql, params);
    return rows.map((r) => toLedger(r)!);
  }

  async getLedgerEntry(id: string): Promise<LedgerEntry | null> {
    return toLedger(await this.getRow('SELECT * FROM account_ledger WHERE id = $1', [id]));
  }

  // ============ notifications ============

  async createNotification(notification: Omit<Notification, 'id' | 'createdAt'> & { id?: string }): Promise<Notification> {
    const id = notification.id || generateId();
    await this.query(
      `INSERT INTO notifications (id, user_id, account_id, type, title, message, read, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 0, $7)`,
      [id, notification.userId, notification.accountId ?? null, notification.type, notification.title, notification.message, NOW()],
    );
    return (await this.getNotification(id))!;
  }

  async listNotifications(userId: string, filters?: { unreadOnly?: boolean; limit?: number }): Promise<Notification[]> {
    let sql = 'SELECT * FROM notifications WHERE user_id = $1'; const params: unknown[] = [userId];
    if (filters?.unreadOnly) { sql += ' AND read = 0'; }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    const rows = await this.getRows(sql, params);
    return rows.map((r) => toNotification(r)!);
  }

  async markNotificationRead(id: string, userId: string): Promise<boolean> {
    const result = await this.query('UPDATE notifications SET read = 1 WHERE id = $1 AND user_id = $2', [id, userId]);
    return (result.rowCount ?? 0) > 0;
  }

  private async getNotification(id: string): Promise<Notification | null> {
    return toNotification(await this.getRow('SELECT * FROM notifications WHERE id = $1', [id]));
  }

  // ============ admin audit ============

  async createAuditLog(log: Omit<AdminAuditLog, 'id' | 'createdAt'> & { id?: string }): Promise<AdminAuditLog> {
    const id = log.id || generateId();
    await this.query(
      `INSERT INTO admin_audit_logs (id, administrator_id, action, target_type, target_id, details, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [id, log.administratorId, log.action, log.targetType, log.targetId ?? null, JSON.stringify(log.details ?? {}), NOW()],
    );
    return (await this.getAuditLog(id))!;
  }

  async listAuditLogs(filters?: { administratorId?: string; action?: string; limit?: number; offset?: number }): Promise<AdminAuditLog[]> {
    let sql = 'SELECT * FROM admin_audit_logs WHERE 1=1'; const params: unknown[] = [];
    if (filters?.administratorId) { sql += ' AND administrator_id = ?'; params.push(filters.administratorId); }
    if (filters?.action) { sql += ' AND action = ?'; params.push(filters.action); }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    if (filters?.offset) { sql += ' OFFSET ?'; params.push(filters.offset); }
    const rows = await this.getRows(sql, params);
    return rows.map((r) => toAudit(r)!);
  }

  private async getAuditLog(id: string): Promise<AdminAuditLog | null> {
    return toAudit(await this.getRow('SELECT * FROM admin_audit_logs WHERE id = $1', [id]));
  }

  // ============ settings ============

  async getAccountSettings(accountId: string): Promise<AccountSettings | null> {
    return toSettings(await this.getRow('SELECT * FROM account_settings WHERE account_id = $1', [accountId]));
  }

  async upsertAccountSettings(accountId: string, settings: Partial<AccountSettings>): Promise<AccountSettings> {
    return this.transaction(() => {
      return this.upsertAccountSettingsTx(accountId, settings);
    });
  }

  private async upsertAccountSettingsTx(accountId: string, settings: Partial<AccountSettings>): Promise<AccountSettings> {
    const existing = await this.getRow('SELECT * FROM account_settings WHERE account_id = $1', [accountId]);
    const now = NOW();
    const map: Record<string, string> = { chartType: 'chart_type', defaultTimeframe: 'default_timeframe', showAskLine: 'show_ask_line', showVolume: 'show_volume', oneClickTrading: 'one_click_trading', notifications: 'notifications' };
    if (existing) {
      const sets: string[] = []; const params: unknown[] = [];
      for (const [key, dbKey] of Object.entries(map)) {
        const v = (settings as any)[key];
        if (v !== undefined) { sets.push(`${dbKey} = ?`); params.push(typeof v === 'boolean' ? (v ? 1 : 0) : v); }
      }
      if (sets.length) {
        sets.push('updated_at = ?'); params.push(now, existing.id);
        await this.query(`UPDATE account_settings SET ${sets.join(', ')} WHERE id = ?`, params);
      }
      return (await this.getAccountSettings(String(existing.id)))!;
    }
    const id = generateId();
    const defaults = { chartType: 'candlestick', defaultTimeframe: 'H1', showAskLine: true, showVolume: true, oneClickTrading: false, notifications: true };
    const values = { ...defaults, ...settings };
    await this.query(
      `INSERT INTO account_settings (id, account_id, chart_type, default_timeframe, show_ask_line, show_volume, one_click_trading, notifications, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [id, accountId, values.chartType, values.defaultTimeframe, values.showAskLine ? 1 : 0, values.showVolume ? 1 : 0, values.oneClickTrading ? 1 : 0, values.notifications ? 1 : 0, now],
    );
    return (await this.getAccountSettings(id))!;
  }

  // ============ admin ============

  async listUsers(filters?: { role?: string; isActive?: boolean; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<User>> {
    let sql = 'SELECT * FROM users WHERE 1=1'; const params: unknown[] = [];
    if (filters?.role) { sql += ' AND role = ?'; params.push(filters.role); }
    if (filters?.isActive !== undefined) { sql += ' AND is_active = ?'; params.push(filters.isActive ? 1 : 0); }
    const countRow = await this.getRow(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ' ORDER BY created_at DESC';
    const { page = 1, pageSize = 50 } = filters ?? {};
    sql += ' LIMIT ? OFFSET ?'; params.push(pageSize, (page - 1) * pageSize);
    const rows = await this.getRows(sql, params);
    return { data: rows.map((r) => toUser(r)!), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async listAllAccounts(filters?: { status?: string; userId?: string; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<DemoAccount>> {
    let sql = 'SELECT * FROM demo_accounts WHERE 1=1'; const params: unknown[] = [];
    if (filters?.status) { sql += ' AND status = ?'; params.push(filters.status); }
    if (filters?.userId) { sql += ' AND user_id = ?'; params.push(filters.userId); }
    const countRow = await this.getRow(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ' ORDER BY updated_at DESC';
    const { page = 1, pageSize = 50 } = filters ?? {};
    sql += ' LIMIT ? OFFSET ?'; params.push(pageSize, (page - 1) * pageSize);
    const rows = await this.getRows(sql, params);
    return { data: rows.map((r) => toAccount(r)!), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async getStats(): Promise<{ users: number; activeUsers: number; accounts: number; openTrades: number; closedTrades: number; instruments: number }> {
    const c = async (q: string) => Number((await this.getRow(q))?.c ?? 0);
    return {
      users: await c('SELECT COUNT(*) AS c FROM users'),
      activeUsers: await c("SELECT COUNT(*) AS c FROM users WHERE is_active = 1"),
      accounts: await c('SELECT COUNT(*) AS c FROM demo_accounts'),
      openTrades: await c("SELECT COUNT(*) AS c FROM positions WHERE status = 'open'"),
      closedTrades: await c("SELECT COUNT(*) AS c FROM positions WHERE status = 'closed'"),
      instruments: await c('SELECT COUNT(*) AS c FROM instruments'),
    };
  }
}
