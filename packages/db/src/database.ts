/**
 * Database adapter interface.
 *
 * The trading engine depends on this interface, not a concrete driver. A
 * SQLite implementation ships so the platform runs without external credentials.
 * A PostgreSQL/Supabase implementation can be added by implementing this same
 * interface and selecting it via the DB_DRIVER env var.
 *
 * Application-layer authorization (user isolation) is enforced here; PostgreSQL
 * RLS should be enabled in production as defense in depth.
 */

import type {
  DemoAccount,
  CreateAccountInput,
  Instrument,
  Tick,
  Candle,
  Order,
  PlaceOrderInput,
  Position,
  ModifyPositionInput,
  ClosePositionInput,
  Deal,
  TradeHistoryFilters,
  LedgerEntry,
  BalanceAdjustmentInput,
  Notification,
  AdminAuditLog,
  InstrumentSpecificationInput,
  PaginatedResponse,
  PaginationParams,
  User,
  Profile,
  AccountSettings,
} from '@mt5/shared';

export interface Database {
  // ---- lifecycle ----
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  health(): Promise<{ ok: boolean; driver: string }>;

  // ---- transactions ----
  transaction<T>(fn: () => T | Promise<T>): Promise<T>;

  // ---- migrations ----
  runMigrations(): Promise<{ applied: number }>;

  // ---- users / profiles ----
  getUserById(id: string): Promise<User | null>;
  getUserByEmail(email: string): Promise<User | null>;
  getUserCredentials(email: string): Promise<{ id: string; email: string; passwordHash: string } | null>;
  createUser(user: { id: string; email: string; passwordHash: string; fullName?: string }): Promise<User>;
  updateUser(id: string, patch: Partial<Pick<User, 'fullName' | 'isActive' | 'role'>>): Promise<User | null>;
  getProfile(userId: string): Promise<Profile | null>;
  upsertProfile(profile: Partial<Profile> & { userId: string }): Promise<Profile>;

  // ---- accounts ----
  getAccount(id: string): Promise<DemoAccount | null>;
  getAccountByLogin(login: string): Promise<DemoAccount | null>;
  listAccountsByUser(userId: string): Promise<DemoAccount[]>;
  createAccount(input: CreateAccountInput): Promise<DemoAccount>;
  updateAccount(id: string, patch: Partial<DemoAccount>): Promise<DemoAccount | null>;
  setAccountStatus(id: string, status: string): Promise<DemoAccount | null>;
  deleteAccount(id: string): Promise<boolean>;

  // ---- account calculations (stored snapshot) ----
  upsertAccountSnapshot(account: Partial<DemoAccount> & { id: string }): Promise<void>;

  // ---- instruments ----
  listInstruments(opts?: { category?: string; tradeable?: boolean; visible?: boolean }): Promise<Instrument[]>;
  getInstrument(id: string): Promise<Instrument | null>;
  getInstrumentBySymbol(symbol: string): Promise<Instrument | null>;
  createInstrument(input: InstrumentSpecificationInput): Promise<Instrument>;
  updateInstrument(id: string, patch: Partial<Instrument>): Promise<Instrument | null>;
  setInstrumentPriceSource(id: string, source: string, providerId?: string): Promise<Instrument | null>;
  deleteInstrument(id: string): Promise<boolean>;

  // ---- market data ----
  upsertTick(tick: Tick): Promise<void>;
  getLatestTick(symbol: string): Promise<Tick | null>;
  getLatestTicks(symbols: string[]): Promise<Map<string, Tick>>;
  upsertCandle(candle: Candle): Promise<void>;
  getCandles(symbol: string, timeframe: string, from: number, to: number, limit?: number): Promise<Candle[]>;
  getLatestCandle(symbol: string, timeframe: string): Promise<Candle | null>;

  // ---- orders ----
  createOrder(order: Omit<Order, 'id' | 'createdAt' | 'updatedAt'> & { id?: string }): Promise<Order>;
  getOrder(id: string): Promise<Order | null>;
  getOrdersByAccount(accountId: string, filters?: { status?: string; symbol?: string; limit?: number }): Promise<Order[]>;
  updateOrder(id: string, patch: Partial<Order>): Promise<Order | null>;
  deleteOrder(id: string): Promise<boolean>;

  // ---- positions ----
  createPosition(position: Omit<Position, 'id' | 'openedAt' | 'updatedAt'> & { id?: string }): Promise<Position>;
  getPosition(id: string): Promise<Position | null>;
  getPositionsByAccount(accountId: string, filters?: { status?: string; symbol?: string }): Promise<Position[]>;
  updatePosition(id: string, patch: Partial<Position>): Promise<Position | null>;
  closePosition(id: string, patch: { closePrice: number; closeProfit: number; commission: number; swap: number }): Promise<Position | null>;

  // ---- deals / history ----
  createDeal(deal: Omit<Deal, 'id'> & { id?: string }): Promise<Deal>;
  getDealsByAccount(accountId: string, filters: TradeHistoryFilters): Promise<PaginatedResponse<Deal>>;
  getDeal(id: string): Promise<Deal | null>;

  // ---- ledger ----
  createLedgerEntry(entry: Omit<LedgerEntry, 'id' | 'createdAt'> & { id?: string }): Promise<LedgerEntry>;
  getLedgerEntries(accountId: string, filters?: { limit?: number; from?: number; to?: number }): Promise<LedgerEntry[]>;
  getLedgerEntry(id: string): Promise<LedgerEntry | null>;

  // ---- notifications ----
  createNotification(notification: Omit<Notification, 'id' | 'createdAt'> & { id?: string }): Promise<Notification>;
  listNotifications(userId: string, filters?: { unreadOnly?: boolean; limit?: number }): Promise<Notification[]>;
  markNotificationRead(id: string, userId: string): Promise<boolean>;

  // ---- admin audit ----
  createAuditLog(log: Omit<AdminAuditLog, 'id' | 'createdAt'> & { id?: string }): Promise<AdminAuditLog>;
  listAuditLogs(filters?: { administratorId?: string; action?: string; limit?: number; offset?: number }): Promise<AdminAuditLog[]>;

  // ---- settings ----
  getAccountSettings(accountId: string): Promise<AccountSettings | null>;
  upsertAccountSettings(accountId: string, settings: Partial<AccountSettings>): Promise<AccountSettings>;

  // ---- admin ----
  listUsers(filters?: { role?: string; isActive?: boolean; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<User>>;
  listAllAccounts(filters?: { status?: string; userId?: string; page?: number; pageSize?: number; limit?: number; offset?: number }): Promise<PaginatedResponse<DemoAccount>>;
  getStats(): Promise<{
    users: number;
    activeUsers: number;
    accounts: number;
    openTrades: number;
    closedTrades: number;
    instruments: number;
  }>;
}

export type IDatabase = Database;
