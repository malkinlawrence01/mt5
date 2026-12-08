/**
 * SQLite database implementation backed by sql.js (pure JS SQLite via WASM).
 *
 * Fully working locally without external credentials and without any native
 * build toolchain. Persists to a file on disk (DB_PATH). The same Database
 * interface is backed by PostgreSQL/Supabase in production via a separate
 * adapter.
 *
 * All financial mutations run inside transactions (BEGIN/COMMIT). Idempotency
 * keys are enforced on orders to prevent duplicate execution.
 */

import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const initSqlJs = require('sql.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
import {
  DemoAccount, CreateAccountInput, Instrument, Tick, Candle, Order,
  PlaceOrderInput, Position, ModifyPositionInput, ClosePositionInput, Deal,
  TradeHistoryFilters, LedgerEntry, Notification,
  AdminAuditLog, InstrumentSpecificationInput, PaginatedResponse, AccountSettings,
  Timeframe, OrderType, OrderExecution, OrderDirection, OrderStatus,
  PositionStatus, AccountType, AccountStatus, InstrumentCategory, LedgerType, UserRole, ChartType, PriceSource, PRICE_SOURCE,
  User, Profile,
} from '@mt5/shared';
import { Database as IDatabase } from './database.js';

const NOW = () => Date.now();

const cast = <T>(v: unknown): T => v as T;

function generateId(): string {
  return (globalThis as any).crypto?.randomUUID ? (globalThis as any).crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const MIGRATIONS_DIR = path.join(__dirname, '..', 'migrations');

function listMigrationFiles(): string[] {
  if (!fs.existsSync(MIGRATIONS_DIR)) return [];
  return fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith('.sql')).sort();
}

function readMigration(file: string): string {
  return fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
}

export class SQLiteDatabase implements IDatabase {
  private dbPath: string;
  private sql: any = null; // sql.js Database API (loaded asynchronously)
  private dirty = false;
  private transactionDepth = 0;

  constructor(dbPath: string) {
    this.dbPath = dbPath;
    const dir = path.dirname(dbPath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  }

  private async getSql(): Promise<any> {
    if (!this.sql) {
      const SQL = await initSqlJs();
      let db: any;
      if (fs.existsSync(this.dbPath)) {
        const data = fs.readFileSync(this.dbPath);
        db = new SQL.Database(new Uint8Array(data));
      } else {
        db = new SQL.Database();
      }
      db.run('PRAGMA journal_mode = WAL');
      db.run('PRAGMA foreign_keys = ON');
      this.sql = db;
    }
    return this.sql;
  }

  private save(): void {
    if (!this.sql || !this.dirty) return;
    try {
      const data = this.sql.export();
      fs.writeFileSync(this.dbPath, data);
      this.dirty = false;
    } catch (e) {
      // eslint-disable-next-line no-console
      console.warn('[db] failed to persist:', e);
    }
  }

  connect(): Promise<void> {
    return this.getSql().then(() => this.ensureMetaTable());
  }

  disconnect(): Promise<void> {
    this.save();
    if (this.sql) {
      try { this.sql.close(); } catch {}
      this.sql = null;
    }
    return Promise.resolve();
  }

  async health(): Promise<{ ok: boolean; driver: string }> {
    try {
      await this.getSql();
      this.sql.run('SELECT 1');
      return { ok: true, driver: 'sqlite' };
    } catch (e) {
      return { ok: false, driver: 'sqlite' };
    }
  }

  private ensureMetaTable(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS _schema_migrations (
        version TEXT PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
    `);
  }

  private alreadyApplied(version: string): boolean {
    return !!this.get('SELECT 1 FROM _schema_migrations WHERE version = ?', [version]);
  }

  private recordMigration(version: string): void {
    this.sql.run('INSERT INTO _schema_migrations (version, applied_at) VALUES (?, ?)', [version, NOW()]);
  }

  async runMigrations(): Promise<{ applied: number }> {
    const files = listMigrationFiles();
    let applied = 0;
    this.sql.exec('BEGIN');
    try {
      for (const file of files) {
        const version = file.replace(/\.sql$/, '');
        if (this.alreadyApplied(version)) continue;
        const sql = readMigration(file);
        this.sql.exec(sql);
        this.recordMigration(version);
        applied += 1;
      }
      this.sql.exec('COMMIT');
    } catch (e) {
      try { this.sql.exec('ROLLBACK'); } catch {}
      throw e;
    }
    this.dirty = true;
    this.save();
    return { applied };
  }

  // ============ helpers ============
  private run(sql: string, params: unknown[] = []): any {
    return this.sql.run(sql, params);
  }

  private get(sql: string, params: unknown[] = []): Record<string, unknown> | undefined {
    const stmt = this.sql.prepare(sql);
    try {
      stmt.bind(params);
      let row: Record<string, unknown> | undefined;
      if (stmt.step()) row = stmt.getAsObject() as Record<string, unknown>;
      return row;
    } finally {
      stmt.free();
    }
  }

  private all(sql: string, params: unknown[] = []): Record<string, unknown>[] {
    const stmt = this.sql.prepare(sql);
    try {
      stmt.bind(params);
      const rows: Record<string, unknown>[] = [];
      while (stmt.step()) rows.push(stmt.getAsObject() as Record<string, unknown>);
      return rows;
    } finally {
      stmt.free();
    }
  }

  async transaction<T>(fn: () => T | Promise<T>): Promise<T> {
    this.transactionDepth += 1;
    const isOuter = this.transactionDepth === 1;
    if (isOuter) this.sql.exec('BEGIN');
    try {
      const result = await fn();
      if (isOuter) {
        this.sql.exec('COMMIT');
        this.dirty = true;
        this.save();
      }
      return result;
    } catch (e) {
      if (isOuter) {
        try { this.sql.exec('ROLLBACK'); } catch {}
      }
      throw e;
    } finally {
      this.transactionDepth -= 1;
    }
  }

  // ============ row mappers ============
  private toAccount(row: Record<string, unknown> | undefined): DemoAccount | null {
    if (!row) return null;
    return {
      id: String(row.id), userId: String(row.user_id), name: String(row.name), login: String(row.login),
      server: String(row.server), type: cast<AccountType>(String(row.type)), status: cast<AccountStatus>(String(row.status)),
      currency: String(row.currency), leverage: Number(row.leverage), balance: Number(row.balance),
      credit: Number(row.credit), equity: Number(row.equity), usedMargin: Number(row.used_margin),
      freeMargin: Number(row.free_margin), marginLevel: row.margin_level == null ? null : Number(row.margin_level),
      floatingPL: Number(row.floating_pl), realisedPL: Number(row.realised_pl), maxVolume: Number(row.max_volume),
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
      lastTradeAt: row.last_trade_at == null ? null : Number(row.last_trade_at),
    };
  }

  private toInstrument(row: Record<string, unknown> | undefined): Instrument | null {
    if (!row) return null;
    return {
      id: String(row.id), symbol: String(row.symbol), name: String(row.name), category: cast<InstrumentCategory>(String(row.category)),
      baseCurrency: row.base_currency == null ? undefined : String(row.base_currency),
      quoteCurrency: row.quote_currency == null ? undefined : String(row.quote_currency),
      description: row.description == null ? undefined : String(row.description),
      priceSource: cast<PriceSource>(String(row.price_source)), providerId: row.provider_id == null ? undefined : String(row.provider_id),
      pricePrecision: Number(row.price_precision), digits: Number(row.digits), tickSize: Number(row.tick_size),
      tickValue: Number(row.tick_value), contractSize: Number(row.contract_size), minVolume: Number(row.min_volume),
      maxVolume: Number(row.max_volume), volumeStep: Number(row.volume_step), spread: Number(row.spread),
      spreadPoints: Number(row.spread_points), commission: Number(row.commission),
      commissionType: cast<'per_lot' | 'per_trade' | 'none'>(String(row.commission_type)), longSwap: Number(row.long_swap), shortSwap: Number(row.short_swap),
      swapType: cast<'none' | 'points' | 'percent'>(String(row.swap_type)), leverageMax: Number(row.leverage_max),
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

  private toOrder(row: Record<string, unknown> | undefined): Order | null {
    if (!row) return null;
    return {
      id: String(row.id), accountId: String(row.account_id), symbol: String(row.symbol), type: cast<OrderType>(String(row.type)),
      execution: cast<OrderExecution>(String(row.execution)), direction: cast<OrderDirection>(String(row.direction)), volume: Number(row.volume), price: Number(row.price),
      stopLoss: row.stop_loss == null ? undefined : Number(row.stop_loss), takeProfit: row.take_profit == null ? undefined : Number(row.take_profit),
      expiry: row.expiry == null ? undefined : Number(row.expiry), status: cast<OrderStatus>(String(row.status)),
      filledVolume: Number(row.filled_volume), averagePrice: row.average_price == null ? undefined : Number(row.average_price),
      commission: Number(row.commission), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
      activatedAt: row.activated_at == null ? undefined : Number(row.activated_at),
      closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
      idempotencyKey: row.idempotency_key == null ? undefined : String(row.idempotency_key),
    };
  }

  private toPosition(row: Record<string, unknown> | undefined): Position | null {
    if (!row) return null;
    return {
      id: String(row.id), accountId: String(row.account_id), symbol: String(row.symbol), direction: cast<OrderDirection>(String(row.direction)),
      volume: Number(row.volume), openPrice: Number(row.open_price), currentPrice: Number(row.current_price),
      stopLoss: row.stop_loss == null ? undefined : Number(row.stop_loss), takeProfit: row.take_profit == null ? undefined : Number(row.take_profit),
      profit: Number(row.profit), commission: Number(row.commission), swap: Number(row.swap), usedMargin: Number(row.used_margin),
      status: cast<PositionStatus>(String(row.status)), openedAt: Number(row.opened_at), updatedAt: Number(row.updated_at),
      closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
      closePrice: row.close_price == null ? undefined : Number(row.close_price),
      closeProfit: row.close_profit == null ? undefined : Number(row.close_profit),
    };
  }

  private toDeal(row: Record<string, unknown> | undefined): Deal | null {
    if (!row) return null;
    return {
      id: String(row.id), accountId: String(row.account_id),
      positionId: row.position_id == null ? undefined : String(row.position_id),
      orderId: row.order_id == null ? undefined : String(row.order_id), symbol: String(row.symbol),
      direction: cast<OrderDirection>(String(row.direction)), entryPrice: Number(row.entry_price),
      exitPrice: row.exit_price == null ? undefined : Number(row.exit_price), volume: Number(row.volume),
      profit: Number(row.profit), commission: Number(row.commission), swap: Number(row.swap),
      openedAt: Number(row.opened_at), closedAt: row.closed_at == null ? undefined : Number(row.closed_at),
      type: cast<'buy' | 'sell' | 'balance' | 'credit' | 'commission' | 'swap'>(String(row.type)),
    };
  }

  private toLedger(row: Record<string, unknown> | undefined): LedgerEntry | null {
    if (!row) return null;
    return {
      id: String(row.id), accountId: String(row.account_id), type: cast<LedgerType>(String(row.type)), amount: Number(row.amount),
      balanceAfter: Number(row.balance_after), description: String(row.description),
      referenceId: row.reference_id == null ? undefined : String(row.reference_id),
      createdBy: row.created_by == null ? undefined : String(row.created_by),
      reason: row.reason == null ? undefined : String(row.reason), createdAt: Number(row.created_at),
    };
  }

  private toNotification(row: Record<string, unknown> | undefined): Notification | null {
    if (!row) return null;
    return {
      id: String(row.id), userId: String(row.user_id),
      accountId: row.account_id == null ? undefined : String(row.account_id), type: String(row.type),
      title: String(row.title), message: String(row.message), read: Boolean(row.read), createdAt: Number(row.created_at),
    };
  }

  private toAudit(row: Record<string, unknown> | undefined): AdminAuditLog | null {
    if (!row) return null;
    return {
      id: String(row.id), administratorId: String(row.administrator_id), action: String(row.action),
      targetType: String(row.target_type), targetId: row.target_id == null ? undefined : String(row.target_id),
      details: row.details == null ? {} : (JSON.parse(String(row.details)) as Record<string, unknown>),
      createdAt: Number(row.created_at),
    };
  }

  private toUser(row: Record<string, unknown> | undefined): User | null {
    if (!row) return null;
    return {
      id: String(row.id), email: String(row.email),
      fullName: row.full_name == null ? undefined : String(row.full_name), role: cast<UserRole>(String(row.role)),
      isActive: Boolean(row.is_active), createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    };
  }

  private toProfile(row: Record<string, unknown> | undefined): Profile | null {
    if (!row) return null;
    return {
      id: String(row.id), userId: String(row.user_id),
      fullName: row.full_name == null ? undefined : String(row.full_name),
      phone: row.phone == null ? undefined : String(row.phone), language: String(row.language),
      theme: cast<'light' | 'dark'>(String(row.theme)), notificationsEnabled: Boolean(row.notifications_enabled),
      createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
    };
  }

  private toSettings(row: Record<string, unknown> | undefined): AccountSettings | null {
    if (!row) return null;
    return {
      id: String(row.id), accountId: String(row.account_id), chartType: cast<ChartType>(String(row.chart_type)),
      defaultTimeframe: cast<Timeframe>(String(row.default_timeframe)), showAskLine: Boolean(row.show_ask_line),
      showVolume: Boolean(row.show_volume), oneClickTrading: Boolean(row.one_click_trading),
      notifications: Boolean(row.notifications), updatedAt: Number(row.updated_at),
    };
  }

  // ============ users / profiles ============
  async getUserById(id: string): Promise<User | null> { return this.toUser(this.get('SELECT * FROM users WHERE id = ?', [id])); }
  async getUserByEmail(email: string): Promise<User | null> { return this.toUser(this.get('SELECT * FROM users WHERE email = ?', [email])); }

  async getUserCredentials(email: string): Promise<{ id: string; email: string; passwordHash: string } | null> {
    const row = this.get('SELECT id, email, password_hash FROM users WHERE email = ?', [email]);
    if (!row) return null;
    return { id: String(row.id), email: String(row.email), passwordHash: String(row.password_hash) };
  }

  async createUser(user: { id: string; email: string; passwordHash: string; fullName?: string }): Promise<User> {
    const id = user.id || generateId();
    const now = NOW();
    this.run(`INSERT INTO users (id, email, password_hash, full_name, role, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, 'user', 1, ?, ?)`, [id, user.email, user.passwordHash, user.fullName ?? null, now, now]);
    this.dirty = true;
    return this.toUser(this.get('SELECT * FROM users WHERE id = ?', [id]))!;
  }

  async updateUser(id: string, patch: Partial<Pick<User, 'fullName' | 'isActive' | 'role'>>): Promise<User | null> {
    const sets: string[] = []; const params: unknown[] = [];
    if (patch.fullName !== undefined) { sets.push('full_name = ?'); params.push(patch.fullName); }
    if (patch.isActive !== undefined) { sets.push('is_active = ?'); params.push(patch.isActive ? 1 : 0); }
    if (patch.role !== undefined) { sets.push('role = ?'); params.push(patch.role); }
    if (sets.length === 0) return this.getUserById(id);
    sets.push('updated_at = ?'); params.push(NOW(), id);
    this.run(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
    return this.getUserById(id);
  }

  async getProfile(userId: string): Promise<Profile | null> { return this.toProfile(this.get('SELECT * FROM profiles WHERE user_id = ?', [userId])); }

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
        this.run(`UPDATE profiles SET ${sets.join(', ')} WHERE id = ?`, params);
      }
      this.dirty = true;
      return this.toProfile(this.get('SELECT * FROM profiles WHERE id = ?', [existing.id]))!;
    }
    const id = generateId();
    this.run(`INSERT INTO profiles (id, user_id, full_name, phone, language, theme, notifications_enabled, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, profile.userId, profile.fullName ?? null, profile.phone ?? null, profile.language ?? 'en', profile.theme ?? 'dark',
        profile.notificationsEnabled !== undefined ? (profile.notificationsEnabled ? 1 : 0) : 1, now, now]);
    this.dirty = true;
    return this.toProfile(this.get('SELECT * FROM profiles WHERE id = ?', [id]))!;
  }

  // ============ accounts ============
  async getAccount(id: string): Promise<DemoAccount | null> { return this.toAccount(this.get('SELECT * FROM demo_accounts WHERE id = ?', [id])); }
  async getAccountByLogin(login: string): Promise<DemoAccount | null> { return this.toAccount(this.get('SELECT * FROM demo_accounts WHERE login = ?', [login])); }

  async listAccountsByUser(userId: string): Promise<DemoAccount[]> {
    return this.all('SELECT * FROM demo_accounts WHERE user_id = ? ORDER BY updated_at DESC', [userId]).map((r) => this.toAccount(r)!);
  }

  async createAccount(input: CreateAccountInput): Promise<DemoAccount> {
    return this.transaction(() => {
      const id = generateId();
      const login = `MT5${Math.floor(10000000 + Math.random() * 90000000)}`;
      const now = NOW();
      const balance = input.startingBalance ?? 10000;
      const leverage = input.leverage ?? 100;
      const maxVolume = input.maxVolume ?? 100;
      const currency = input.currency ?? 'USD';
      const server = input.server ?? 'DemoServer';
      this.run(`INSERT INTO demo_accounts (id, user_id, name, login, server, type, status, currency, leverage, balance, credit, equity, used_margin, free_margin, margin_level, floating_pl, realised_pl, max_volume, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'demo', 'active', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, input.userId, input.name, login, server, currency, leverage, balance, 0, balance, 0, balance, null, 0, 0, maxVolume, now, now]);
      this.run(`INSERT INTO account_ledger (id, account_id, type, amount, balance_after, description, reference_id, created_by, reason, created_at)
        VALUES (?, ?, 'deposit', ?, ?, 'Initial demo balance', NULL, NULL, 'account_creation', ?)`,
        [generateId(), id, balance, balance, now]);
      return this.toAccount(this.get('SELECT * FROM demo_accounts WHERE id = ?', [id]))!;
    });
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
    this.run(`UPDATE demo_accounts SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
    return this.getAccount(id);
  }

  async setAccountStatus(id: string, status: string): Promise<DemoAccount | null> {
    return this.updateAccount(id, { status: status as any });
  }

  async deleteAccount(id: string): Promise<boolean> {
    const r = this.run('DELETE FROM demo_accounts WHERE id = ?', [id]);
    this.dirty = true;
    return (r.changes ?? 0) > 0;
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
    this.run(`UPDATE demo_accounts SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
  }

  // ============ instruments ============
  async listInstruments(opts?: { category?: string; tradeable?: boolean; visible?: boolean }): Promise<Instrument[]> {
    let sql = 'SELECT * FROM instruments WHERE 1=1'; const params: unknown[] = [];
    if (opts?.category) { sql += ' AND category = ?'; params.push(opts.category); }
    if (opts?.tradeable !== undefined) { sql += ' AND is_tradeable = ?'; params.push(opts.tradeable ? 1 : 0); }
    if (opts?.visible !== undefined) { sql += ' AND is_visible = ?'; params.push(opts.visible ? 1 : 0); }
    sql += ' ORDER BY category, symbol';
    return this.all(sql, params).map((r) => this.toInstrument(r)!);
  }

  async getInstrument(id: string): Promise<Instrument | null> { return this.toInstrument(this.get('SELECT * FROM instruments WHERE id = ?', [id])); }
  async getInstrumentBySymbol(symbol: string): Promise<Instrument | null> { return this.toInstrument(this.get('SELECT * FROM instruments WHERE symbol = ?', [symbol])); }

  async createInstrument(input: InstrumentSpecificationInput): Promise<Instrument> {
    const id = generateId(); const now = NOW();
    const precision = input.pricePrecision ?? 5; const digits = input.digits ?? precision;
    const spread = input.spread ?? 10; const minVolume = input.minVolume ?? 0.01;
    const maxVolume = input.maxVolume ?? 100; const volumeStep = input.volumeStep ?? 0.01;
    const contractSize = input.contractSize ?? 100000; const commission = input.commission ?? 0;
    const leverageMax = input.leverageMax ?? 100;
    const priceSource = input.priceSource ?? PRICE_SOURCE.SIMULATED;
    const tickSize = Math.pow(10, -digits);
    this.run(`INSERT INTO instruments (id, symbol, name, category, price_source, price_precision, digits, tick_size, tick_value,
       contract_size, min_volume, max_volume, volume_step, spread, spread_points, commission, commission_type,
       long_swap, short_swap, swap_type, leverage_max, is_tradeable, is_visible, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, input.symbol, input.name, input.category, priceSource, precision, digits, tickSize, 1,
        contractSize, minVolume, maxVolume, volumeStep, spread, spread, commission, 'none', 0, 0, 'points',
        leverageMax, 1, 1, now, now]);
    this.dirty = true;
    return this.toInstrument(this.get('SELECT * FROM instruments WHERE id = ?', [id]))!;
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
    this.run(`UPDATE instruments SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
    return this.getInstrument(id);
  }

  async setInstrumentPriceSource(id: string, source: string, providerId?: string): Promise<Instrument | null> {
    return this.updateInstrument(id, { priceSource: source as any, providerId: providerId ?? undefined });
  }

  async deleteInstrument(id: string): Promise<boolean> {
    const r = this.run('DELETE FROM instruments WHERE id = ?', [id]);
    this.dirty = true;
    return (r.changes ?? 0) > 0;
  }

  // ============ market data ============
  async upsertTick(tick: Tick): Promise<void> {
    const now = NOW();
    this.run(`INSERT INTO market_quotes (id, symbol, bid, ask, spread, timestamp, source)
      VALUES (?, ?, ?, ?, ?, ?, ?)`, [generateId(), tick.symbol, tick.bid, tick.ask, tick.spread, tick.timestamp, tick.source]);
    const inst = await this.getInstrumentBySymbol(tick.symbol);
    if (inst) {
      const dailyChange = inst.lastBid == null ? 0 : tick.bid - inst.lastBid;
      const dailyChangePercent = inst.lastBid == null || inst.lastBid === 0 ? 0 : (dailyChange / inst.lastBid) * 100;
      this.run(`UPDATE instruments SET last_bid = ?, last_ask = ?, last_spread = ?, last_update = ?, daily_change = ?, daily_change_percent = ?, updated_at = ? WHERE id = ?`,
        [tick.bid, tick.ask, tick.spread, tick.timestamp, dailyChange, dailyChangePercent, now, inst.id]);
    }
    this.dirty = true;
  }

  async getLatestTick(symbol: string): Promise<Tick | null> {
    const row = this.get('SELECT * FROM market_quotes WHERE symbol = ? ORDER BY timestamp DESC LIMIT 1', [symbol]);
    if (!row) return null;
    return { symbol: String(row.symbol), bid: Number(row.bid), ask: Number(row.ask), spread: Number(row.spread), timestamp: Number(row.timestamp), source: cast<PriceSource>(String(row.source)) };
  }

  async getLatestTicks(symbols: string[]): Promise<Map<string, Tick>> {
    const map = new Map<string, Tick>();
    if (symbols.length === 0) return map;
    const placeholders = symbols.map(() => '?').join(',');
    const rows = this.all(
      `SELECT mq.* FROM market_quotes mq
       INNER JOIN (SELECT symbol, MAX(timestamp) AS max_ts FROM market_quotes WHERE symbol IN (${placeholders}) GROUP BY symbol) latest
       ON mq.symbol = latest.symbol AND mq.timestamp = latest.max_ts`, symbols);
    for (const row of rows) map.set(String(row.symbol), { symbol: String(row.symbol), bid: Number(row.bid), ask: Number(row.ask), spread: Number(row.spread), timestamp: Number(row.timestamp), source: cast<PriceSource>(String(row.source)) });
    return map;
  }

  async upsertCandle(candle: Candle): Promise<void> {
    this.run(`INSERT OR REPLACE INTO candles (id, symbol, timeframe, open, high, low, close, volume, time, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, [generateId(), candle.symbol, candle.timeframe, candle.open, candle.high, candle.low, candle.close, candle.volume, candle.time, NOW()]);
    this.dirty = true;
  }

  async getCandles(symbol: string, timeframe: string, from: number, to: number, limit?: number): Promise<Candle[]> {
    let sql = `SELECT * FROM candles WHERE symbol = ? AND timeframe = ? AND time >= ? AND time <= ? ORDER BY time ASC`;
    const params: unknown[] = [symbol, timeframe, from, to];
    if (limit) { sql += ' LIMIT ?'; params.push(limit); }
    return this.all(sql, params).map((r) => ({ symbol: String(r.symbol), timeframe: String(r.timeframe) as Timeframe, open: Number(r.open), high: Number(r.high), low: Number(r.low), close: Number(r.close), volume: Number(r.volume), time: Number(r.time) }));
  }

  async getLatestCandle(symbol: string, timeframe: string): Promise<Candle | null> {
    const row = this.get('SELECT * FROM candles WHERE symbol = ? AND timeframe = ? ORDER BY time DESC LIMIT 1', [symbol, timeframe]);
    if (!row) return null;
    return { symbol: String(row.symbol), timeframe: String(row.timeframe) as Timeframe, open: Number(row.open), high: Number(row.high), low: Number(row.low), close: Number(row.close), volume: Number(row.volume), time: Number(row.time) };
  }

  // ============ orders ============
  async createOrder(order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Order> {
    return this.transaction(() => {
      const id = order.id || generateId();
      const now = NOW();
      if (order.idempotencyKey) {
        const existing = this.get('SELECT id FROM orders WHERE idempotency_key = ? AND account_id = ?', [order.idempotencyKey, order.accountId]);
        if (existing) return this.toOrder(this.get('SELECT * FROM orders WHERE id = ?', [String(existing.id)]))!;
      }
      this.run(`INSERT INTO orders (id, account_id, symbol, type, execution, direction, volume, price, stop_loss, take_profit, expiry,
         status, filled_volume, average_price, commission, created_at, updated_at, idempotency_key)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'new', 0, NULL, 0, ?, ?, ?)`,
        [id, order.accountId, order.symbol, order.type, order.execution, order.direction, order.volume, order.price,
          order.stopLoss ?? null, order.takeProfit ?? null, order.expiry ?? null, now, now, order.idempotencyKey ?? null]);
      this.dirty = true;
      return this.toOrder(this.get('SELECT * FROM orders WHERE id = ?', [id]))!;
    });
  }

  async getOrder(id: string): Promise<Order | null> { return this.toOrder(this.get('SELECT * FROM orders WHERE id = ?', [id])); }

  async getOrdersByAccount(accountId: string, filters?: { status?: string; symbol?: string; limit?: number }): Promise<Order[]> {
    let sql = 'SELECT * FROM orders WHERE account_id = ?'; const params: unknown[] = [accountId];
    if (filters?.status) { sql += ' AND status = ?'; params.push(filters.status); }
    if (filters?.symbol) { sql += ' AND symbol = ?'; params.push(filters.symbol); }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    return this.all(sql, params).map((r) => this.toOrder(r)!);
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
    this.run(`UPDATE orders SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
    return this.getOrder(id);
  }

  async deleteOrder(id: string): Promise<boolean> {
    const r = this.run('DELETE FROM orders WHERE id = ?', [id]);
    this.dirty = true;
    return (r.changes ?? 0) > 0;
  }

  // ============ positions ============
  async createPosition(position: Omit<Position, 'id' | 'openedAt' | 'updatedAt'> & { id?: string }): Promise<Position> {
    return this.transaction(() => {
      const id = position.id || generateId();
      const now = NOW();
      this.run(`INSERT INTO positions (id, account_id, symbol, direction, volume, open_price, current_price, stop_loss, take_profit,
         profit, commission, swap, used_margin, status, opened_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)`,
        [id, position.accountId, position.symbol, position.direction, position.volume, position.openPrice,
          position.currentPrice, position.stopLoss ?? null, position.takeProfit ?? null, position.profit,
          position.commission, position.swap, position.usedMargin, now, now]);
      this.dirty = true;
      return this.toPosition(this.get('SELECT * FROM positions WHERE id = ?', [id]))!;
    });
  }

  async getPosition(id: string): Promise<Position | null> { return this.toPosition(this.get('SELECT * FROM positions WHERE id = ?', [id])); }

  async getPositionsByAccount(accountId: string, filters?: { status?: string; symbol?: string }): Promise<Position[]> {
    let sql = 'SELECT * FROM positions WHERE account_id = ?'; const params: unknown[] = [accountId];
    if (filters?.status) { sql += ' AND status = ?'; params.push(filters.status); }
    if (filters?.symbol) { sql += ' AND symbol = ?'; params.push(filters.symbol); }
    sql += ' ORDER BY opened_at DESC';
    return this.all(sql, params).map((r) => this.toPosition(r)!);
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
    this.run(`UPDATE positions SET ${sets.join(', ')} WHERE id = ?`, params);
    this.dirty = true;
    return this.getPosition(id);
  }

  async closePosition(id: string, patch: { closePrice: number; closeProfit: number; commission: number; swap: number }): Promise<Position | null> {
    const pos = await this.getPosition(id);
    if (!pos) return null;
    const now = NOW();
    this.run(`UPDATE positions SET status = 'closed', current_price = ?, close_price = ?, close_profit = ?, profit = ?,
       commission = ?, swap = ?, updated_at = ?, closed_at = ? WHERE id = ?`,
      [patch.closePrice, patch.closePrice, patch.closeProfit, patch.closeProfit, patch.commission, patch.swap, now, now, id]);
    this.dirty = true;
    return this.getPosition(id);
  }

  // ============ deals / history ============
  async createDeal(deal: Omit<Deal, 'id'> & { id?: string }): Promise<Deal> {
    const id = deal.id || generateId();
    this.run(`INSERT INTO deals (id, account_id, position_id, order_id, symbol, direction, entry_price, exit_price, volume,
       profit, commission, swap, opened_at, closed_at, type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, deal.accountId, deal.positionId ?? null, deal.orderId ?? null, deal.symbol, deal.direction,
        deal.entryPrice, deal.exitPrice ?? null, deal.volume, deal.profit, deal.commission, deal.swap,
        deal.openedAt, deal.closedAt ?? null, deal.type]);
    this.dirty = true;
    return this.toDeal(this.get('SELECT * FROM deals WHERE id = ?', [id]))!;
  }

  async getDealsByAccount(accountId: string, filters: TradeHistoryFilters): Promise<PaginatedResponse<Deal>> {
    const { page = 1, pageSize = 50 } = filters;
    let sql = 'SELECT * FROM deals WHERE account_id = ?'; const params: unknown[] = [accountId];
    if (filters.symbol) { sql += ' AND symbol = ?'; params.push(filters.symbol); }
    if (filters.direction) { sql += ' AND direction = ?'; params.push(filters.direction); }
    if (filters.from !== undefined) { sql += ' AND opened_at >= ?'; params.push(filters.from); }
    if (filters.to !== undefined) { sql += ' AND opened_at <= ?'; params.push(filters.to); }
    if (filters.minProfit !== undefined) { sql += ' AND profit >= ?'; params.push(filters.minProfit); }
    if (filters.maxProfit !== undefined) { sql += ' AND profit <= ?'; params.push(filters.maxProfit); }
    const countRow = this.get(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ' ORDER BY opened_at DESC LIMIT ? OFFSET ?';
    params.push(pageSize, (page - 1) * pageSize);
    return {
      data: this.all(sql, params).map((r) => this.toDeal(r)!),
      page, pageSize, total, totalPages: Math.ceil(total / pageSize),
    };
  }

  async getDeal(id: string): Promise<Deal | null> { return this.toDeal(this.get('SELECT * FROM deals WHERE id = ?', [id])); }

  // ============ ledger ============
  async createLedgerEntry(entry: Omit<LedgerEntry, 'id' | 'createdAt'> & { id?: string }): Promise<LedgerEntry> {
    const id = entry.id || generateId();
    this.run(`INSERT INTO account_ledger (id, account_id, type, amount, balance_after, description, reference_id, created_by, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [id, entry.accountId, entry.type, entry.amount, entry.balanceAfter, entry.description,
        entry.referenceId ?? null, entry.createdBy ?? null, entry.reason ?? null, NOW()]);
    this.dirty = true;
    return this.toLedger(this.get('SELECT * FROM account_ledger WHERE id = ?', [id]))!;
  }

  async getLedgerEntries(accountId: string, filters?: { limit?: number; from?: number; to?: number }): Promise<LedgerEntry[]> {
    let sql = 'SELECT * FROM account_ledger WHERE account_id = ?'; const params: unknown[] = [accountId];
    if (filters?.from !== undefined) { sql += ' AND created_at >= ?'; params.push(filters.from); }
    if (filters?.to !== undefined) { sql += ' AND created_at <= ?'; params.push(filters.to); }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    return this.all(sql, params).map((r) => this.toLedger(r)!);
  }

  async getLedgerEntry(id: string): Promise<LedgerEntry | null> { return this.toLedger(this.get('SELECT * FROM account_ledger WHERE id = ?', [id])); }

  // ============ notifications ============
  async createNotification(notification: Omit<Notification, 'id' | 'createdAt'> & { id?: string }): Promise<Notification> {
    const id = notification.id || generateId();
    this.run(`INSERT INTO notifications (id, user_id, account_id, type, title, message, read, created_at)
      VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [id, notification.userId, notification.accountId ?? null, notification.type, notification.title, notification.message, NOW()]);
    this.dirty = true;
    return this.toNotification(this.get('SELECT * FROM notifications WHERE id = ?', [id]))!;
  }

  async listNotifications(userId: string, filters?: { unreadOnly?: boolean; limit?: number }): Promise<Notification[]> {
    let sql = 'SELECT * FROM notifications WHERE user_id = ?'; const params: unknown[] = [userId];
    if (filters?.unreadOnly) { sql += ' AND read = 0'; }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    return this.all(sql, params).map((r) => this.toNotification(r)!);
  }

  async markNotificationRead(id: string, userId: string): Promise<boolean> {
    const r = this.run('UPDATE notifications SET read = 1 WHERE id = ? AND user_id = ?', [id, userId]);
    this.dirty = true;
    return (r.changes ?? 0) > 0;
  }

  // ============ admin audit ============
  async createAuditLog(log: Omit<AdminAuditLog, 'id' | 'createdAt'> & { id?: string }): Promise<AdminAuditLog> {
    const id = log.id || generateId();
    this.run(`INSERT INTO admin_audit_logs (id, administrator_id, action, target_type, target_id, details, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, log.administratorId, log.action, log.targetType, log.targetId ?? null, JSON.stringify(log.details ?? {}), NOW()]);
    this.dirty = true;
    return this.toAudit(this.get('SELECT * FROM admin_audit_logs WHERE id = ?', [id]))!;
  }

  async listAuditLogs(filters?: { administratorId?: string; action?: string; limit?: number; offset?: number }): Promise<AdminAuditLog[]> {
    let sql = 'SELECT * FROM admin_audit_logs WHERE 1=1'; const params: unknown[] = [];
    if (filters?.administratorId) { sql += ' AND administrator_id = ?'; params.push(filters.administratorId); }
    if (filters?.action) { sql += ' AND action = ?'; params.push(filters.action); }
    sql += ' ORDER BY created_at DESC';
    if (filters?.limit) { sql += ' LIMIT ?'; params.push(filters.limit); }
    if (filters?.offset) { sql += ' OFFSET ?'; params.push(filters.offset); }
    return this.all(sql, params).map((r) => this.toAudit(r)!);
  }

  // ============ settings ============
  async getAccountSettings(accountId: string): Promise<AccountSettings | null> { return this.toSettings(this.get('SELECT * FROM account_settings WHERE account_id = ?', [accountId])); }

  async upsertAccountSettings(accountId: string, settings: Partial<AccountSettings>): Promise<AccountSettings> {
    return this.transaction(() => {
      const existing = this.get('SELECT * FROM account_settings WHERE account_id = ?', [accountId]);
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
          this.run(`UPDATE account_settings SET ${sets.join(', ')} WHERE id = ?`, params);
        }
        this.dirty = true;
        return this.toSettings(this.get('SELECT * FROM account_settings WHERE id = ?', [existing.id]))!;
      }
      const id = generateId();
      const defaults = { chartType: 'candlestick', defaultTimeframe: 'H1', showAskLine: true, showVolume: true, oneClickTrading: false, notifications: true };
      const values: any = { ...defaults, ...settings };
      this.run(`INSERT INTO account_settings (id, account_id, chart_type, default_timeframe, show_ask_line, show_volume, one_click_trading, notifications, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, accountId, values.chartType, values.defaultTimeframe, values.showAskLine ? 1 : 0, values.showVolume ? 1 : 0, values.oneClickTrading ? 1 : 0, values.notifications ? 1 : 0, now]);
      this.dirty = true;
      return this.toSettings(this.get('SELECT * FROM account_settings WHERE id = ?', [id]))!;
    });
  }

  // ============ admin ============
  async listUsers(filters?: { role?: string; isActive?: boolean; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<User>> {
    let sql = 'SELECT * FROM users WHERE 1=1'; const params: unknown[] = [];
    if (filters?.role) { sql += ' AND role = ?'; params.push(filters.role); }
    if (filters?.isActive !== undefined) { sql += ' AND is_active = ?'; params.push(filters.isActive ? 1 : 0); }
    const countRow = this.get(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ' ORDER BY created_at DESC';
    const { page = 1, pageSize = 50 } = filters ?? {};
    sql += ' LIMIT ? OFFSET ?'; params.push(pageSize, (page - 1) * pageSize);
    return { data: this.all(sql, params).map((r) => this.toUser(r)!), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async listAllAccounts(filters?: { status?: string; userId?: string; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<DemoAccount>> {
    let sql = 'SELECT * FROM demo_accounts WHERE 1=1'; const params: unknown[] = [];
    if (filters?.status) { sql += ' AND status = ?'; params.push(filters.status); }
    if (filters?.userId) { sql += ' AND user_id = ?'; params.push(filters.userId); }
    const countRow = this.get(`SELECT COUNT(*) AS c FROM (${sql})`, params);
    const total = Number((countRow as any)?.c ?? 0);
    sql += ' ORDER BY updated_at DESC';
    const { page = 1, pageSize = 50 } = filters ?? {};
    sql += ' LIMIT ? OFFSET ?'; params.push(pageSize, (page - 1) * pageSize);
    return { data: this.all(sql, params).map((r) => this.toAccount(r)!), page, pageSize, total, totalPages: Math.ceil(total / pageSize) };
  }

  async getStats(): Promise<{ users: number; activeUsers: number; accounts: number; openTrades: number; closedTrades: number; instruments: number }> {
    const c = (q: string) => Number((this.get(q) as any)?.c ?? 0);
    return {
      users: c('SELECT COUNT(*) AS c FROM users'),
      activeUsers: c("SELECT COUNT(*) AS c FROM users WHERE is_active = 1"),
      accounts: c('SELECT COUNT(*) AS c FROM demo_accounts'),
      openTrades: c("SELECT COUNT(*) AS c FROM positions WHERE status = 'open'"),
      closedTrades: c("SELECT COUNT(*) AS c FROM positions WHERE status = 'closed'"),
      instruments: c('SELECT COUNT(*) AS c FROM instruments'),
    };
  }
}
