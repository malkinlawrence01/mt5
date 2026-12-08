/**
 * Shared TypeScript types for the MT5 Demo Simulator.
 * Used by frontend and backend to keep the domain model consistent.
 */

import type {
  OrderDirection,
  OrderExecution,
  OrderStatus,
  OrderType,
  PositionStatus,
  AccountStatus,
  AccountType,
  InstrumentCategory,
  PriceSource,
  Timeframe,
  ChartType,
  UserRole,
  LedgerType,
  WSMessageType,
} from './constants.js';

// Re-export the discriminant union types so consuming packages can import them
// from a single shared module.
export type {
  OrderDirection,
  OrderExecution,
  OrderStatus,
  OrderType,
  PositionStatus,
  AccountStatus,
  AccountType,
  InstrumentCategory,
  PriceSource,
  Timeframe,
  ChartType,
  UserRole,
  LedgerType,
  WSMessageType,
} from './constants.js';

export type ID = string;
export type Timestamp = number; // Unix ms

// ---------- Pagination ----------
export interface PaginationParams {
  page?: number;
  pageSize?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

// ---------- User / Profile ----------
export interface User {
  id: ID;
  email: string;
  fullName?: string;
  role: UserRole;
  isActive: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Profile {
  id: ID;
  userId: ID;
  fullName?: string;
  phone?: string;
  language: string;
  theme: 'light' | 'dark';
  notificationsEnabled: boolean;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface RegisterInput {
  email: string;
  password: string;
  fullName?: string;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// ---------- Account ----------
export interface DemoAccount {
  id: ID;
  userId: ID;
  name: string;
  login: string; // account number displayed to user
  server: string;
  type: AccountType;
  status: AccountStatus;
  currency: string;
  leverage: number;
  balance: number; // in minor/currency units as decimal-safe number
  credit: number;
  equity: number;
  usedMargin: number;
  freeMargin: number;
  marginLevel: number | null;
  floatingPL: number;
  realisedPL: number;
  maxVolume: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  lastTradeAt: Timestamp | null;
}

export interface CreateAccountInput {
  userId: ID;
  name: string;
  server?: string;
  currency?: string;
  leverage?: number;
  startingBalance?: number;
  maxVolume?: number;
}

export interface AccountSettings {
  id: ID;
  accountId: ID;
  chartType: ChartType;
  defaultTimeframe: Timeframe;
  showAskLine: boolean;
  showVolume: boolean;
  oneClickTrading: boolean;
  notifications: boolean;
  updatedAt: Timestamp;
}

// ---------- Instruments ----------
export interface Instrument {
  id: ID;
  symbol: string;
  name: string;
  category: InstrumentCategory;
  baseCurrency?: string;
  quoteCurrency?: string;
  description?: string;
  priceSource: PriceSource;
  providerId?: ID;
  pricePrecision: number;
  digits: number;
  tickSize: number;
  tickValue: number;
  contractSize: number;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
  spread: number; // in points
  spreadPoints: number;
  commission: number;
  commissionType: 'per_lot' | 'per_trade' | 'none';
  longSwap: number;
  shortSwap: number;
  swapType: 'points' | 'percent' | 'none';
  leverageMax: number;
  isTradeable: boolean;
  isVisible: boolean;
  isFavourite?: boolean; // client-side annotation
  lastBid?: number;
  lastAsk?: number;
  lastSpread?: number;
  lastUpdate?: Timestamp;
  dailyChange?: number;
  dailyChangePercent?: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface InstrumentSpecificationInput {
  symbol: string;
  name: string;
  category: InstrumentCategory;
  priceSource: PriceSource;
  pricePrecision: number;
  digits: number;
  contractSize: number;
  minVolume: number;
  maxVolume: number;
  volumeStep: number;
  spread: number;
  commission?: number;
  leverageMax?: number;
}

// ---------- Market quotes ----------
export interface Tick {
  symbol: string;
  bid: number;
  ask: number;
  spread: number;
  timestamp: Timestamp;
  source: PriceSource;
}

export interface Candle {
  symbol: string;
  timeframe: Timeframe;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  time: Timestamp; // open time
}

// ---------- Orders ----------
export interface Order {
  id: ID;
  accountId: ID;
  symbol: string;
  type: OrderType;
  execution: OrderExecution;
  direction: OrderDirection;
  volume: number;
  price: number; // requested price
  stopLoss?: number;
  takeProfit?: number;
  expiry?: Timestamp;
  status: OrderStatus;
  filledVolume: number;
  averagePrice?: number;
  commission: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
  activatedAt?: Timestamp;
  closedAt?: Timestamp;
  idempotencyKey?: string;
}

export interface PlaceOrderInput {
  accountId: ID;
  symbol: string;
  type: OrderType;
  execution: OrderExecution;
  direction: OrderDirection;
  volume: number;
  price?: number;
  stopLoss?: number;
  takeProfit?: number;
  expiry?: Timestamp;
  idempotencyKey?: string;
}

// ---------- Positions ----------
export interface Position {
  id: ID;
  accountId: ID;
  symbol: string;
  direction: OrderDirection;
  volume: number;
  openPrice: number;
  currentPrice: number;
  stopLoss?: number;
  takeProfit?: number;
  profit: number; // floating P/L
  commission: number;
  swap: number;
  usedMargin: number;
  status: PositionStatus;
  openedAt: Timestamp;
  updatedAt: Timestamp;
  closedAt?: Timestamp;
  closePrice?: number;
  closeProfit?: number;
}

export interface ModifyPositionInput {
  positionId: ID;
  accountId: ID;
  stopLoss?: number;
  takeProfit?: number;
}

export interface ClosePositionInput {
  positionId: ID;
  accountId: ID;
  volume?: number; // partial close volume
}

// ---------- Deals / History ----------
export interface Deal {
  id: ID;
  accountId: ID;
  positionId?: ID;
  orderId?: ID;
  symbol: string;
  direction: OrderDirection;
  entryPrice: number;
  exitPrice?: number;
  volume: number;
  profit: number;
  commission: number;
  swap: number;
  openedAt: Timestamp;
  closedAt?: Timestamp;
  type: 'buy' | 'sell' | 'balance' | 'credit' | 'commission' | 'swap';
}

export interface TradeHistoryFilters {
  accountId?: ID;
  symbol?: string;
  direction?: OrderDirection;
  from?: Timestamp;
  to?: Timestamp;
  minProfit?: number;
  maxProfit?: number;
  page?: number;
  pageSize?: number;
}

// ---------- Account ledger ----------
export interface LedgerEntry {
  id: ID;
  accountId: ID;
  type: LedgerType;
  amount: number;
  balanceAfter: number;
  description: string;
  referenceId?: ID; // order/position/deal id
  createdBy?: ID; // admin id for adjustments
  reason?: string;
  createdAt: Timestamp;
}

export interface BalanceAdjustmentInput {
  accountId: ID;
  amount: number;
  reason: string;
  administratorId: ID;
}

// ---------- Notifications ----------
export interface Notification {
  id: ID;
  userId: ID;
  accountId?: ID;
  type: string;
  title: string;
  message: string;
  read: boolean;
  createdAt: Timestamp;
}

// ---------- Admin audit ----------
export interface AdminAuditLog {
  id: ID;
  administratorId: ID;
  action: string;
  targetType: string;
  targetId?: ID;
  details: Record<string, unknown>;
  createdAt: Timestamp;
}

// ---------- Price source config ----------
export interface InstrumentFeedConfig {
  instrumentId: ID;
  symbol: string;
  source: PriceSource;
  providerId?: ID;
  volatility?: number;
  enabled: boolean;
}

// ---------- Error ----------
export interface AppError {
  code: string;
  message: string;
  statusCode: number;
  details?: Record<string, unknown>;
}
