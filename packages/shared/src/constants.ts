/**
 * Shared constants for the MT5 Demo Simulator.
 * These are used by both frontend and backend to keep values consistent.
 */

// --- Order types ---
export const ORDER_TYPE = {
  MARKET: 'market',
  PENDING: 'pending',
} as const;

export type OrderType = (typeof ORDER_TYPE)[keyof typeof ORDER_TYPE];

export const ORDER_DIRECTION = {
  BUY: 'buy',
  SELL: 'sell',
} as const;

export type OrderDirection = (typeof ORDER_DIRECTION)[keyof typeof ORDER_DIRECTION];

export const ORDER_EXECUTION = {
  MARKET: 'market',
  BUY_LIMIT: 'buy_limit',
  SELL_LIMIT: 'sell_limit',
  BUY_STOP: 'buy_stop',
  SELL_STOP: 'sell_stop',
} as const;

export type OrderExecution = (typeof ORDER_EXECUTION)[keyof typeof ORDER_EXECUTION];

export const ORDER_STATUS = {
  NEW: 'new',
  PENDING: 'pending',
  ACTIVE: 'active',
  PARTIAL: 'partial',
  FILLED: 'filled',
  CANCELLED: 'cancelled',
  REJECTED: 'rejected',
  EXPIRED: 'expired',
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const POSITION_STATUS = {
  OPEN: 'open',
  CLOSED: 'closed',
  PARTIAL: 'partial',
} as const;

export type PositionStatus = (typeof POSITION_STATUS)[keyof typeof POSITION_STATUS];

// --- Account ---
export const ACCOUNT_STATUS = {
  ACTIVE: 'active',
  SUSPENDED: 'suspended',
  CLOSED: 'closed',
} as const;

export type AccountStatus = (typeof ACCOUNT_STATUS)[keyof typeof ACCOUNT_STATUS];

export const ACCOUNT_TYPE = {
  DEMO: 'demo',
} as const;

export type AccountType = (typeof ACCOUNT_TYPE)[keyof typeof ACCOUNT_TYPE];

export const DEFAULT_LEVERAGE = 100;
export const DEFAULT_STARTING_BALANCE = 10000;
export const DEFAULT_CURRENCY = 'USD';

// --- Instrument categories ---
export const INSTRUMENT_CATEGORY = {
  FOREX: 'forex',
  GOLD: 'gold',
  INDICES: 'indices',
  CRYPTO: 'crypto',
  SYNTHETIC: 'synthetic',
} as const;

export type InstrumentCategory = (typeof INSTRUMENT_CATEGORY)[keyof typeof INSTRUMENT_CATEGORY];

// --- Price source ---
export const PRICE_SOURCE = {
  REAL: 'real',
  SIMULATED: 'simulated',
  DISABLED: 'disabled',
} as const;

export type PriceSource = (typeof PRICE_SOURCE)[keyof typeof PRICE_SOURCE];

// --- Timeframes (MT5) ---
export const TIMEFRAMES = {
  M1: 'M1',
  M5: 'M5',
  M15: 'M15',
  M30: 'M30',
  H1: 'H1',
  H4: 'H4',
  D1: 'D1',
  W1: 'W1',
  MN1: 'MN1',
} as const;

export type Timeframe = (typeof TIMEFRAMES)[keyof typeof TIMEFRAMES];

export const TIMEFRAME_SECONDS: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
  D1: 86400,
  W1: 604800,
  MN1: 2592000,
};

// --- Chart types ---
export const CHART_TYPE = {
  CANDLESTICK: 'candlestick',
  OHLC: 'ohlc',
  LINE: 'line',
} as const;

export type ChartType = (typeof CHART_TYPE)[keyof typeof CHART_TYPE];

// --- Roles ---
export const USER_ROLE = {
  USER: 'user',
  ADMIN: 'admin',
} as const;

export type UserRole = (typeof USER_ROLE)[keyof typeof USER_ROLE];

// --- Ledger entry types ---
export const LEDGER_TYPE = {
  DEPOSIT: 'deposit',
  WITHDRAWAL: 'withdrawal',
  TRADE_PROFIT: 'trade_profit',
  TRADE_LOSS: 'trade_loss',
  COMMISSION: 'commission',
  SWAP: 'swap',
  ADJUSTMENT: 'adjustment',
} as const;

export type LedgerType = (typeof LEDGER_TYPE)[keyof typeof LEDGER_TYPE];

// --- Pagination defaults ---
export const DEFAULT_PAGE_SIZE = 50;
export const MAX_PAGE_SIZE = 200;

// --- WebSocket message types ---
export const WS_MESSAGE = {
  PRICE_UPDATE: 'price_update',
  CANDLE_UPDATE: 'candle_update',
  ORDER_UPDATE: 'order_update',
  POSITION_UPDATE: 'position_update',
  ACCOUNT_UPDATE: 'account_update',
  NOTIFICATION: 'notification',
  SUBSCRIBE: 'subscribe',
  UNSUBSCRIBE: 'unsubscribe',
  HEARTBEAT: 'heartbeat',
  ERROR: 'error',
} as const;

export type WSMessageType = (typeof WS_MESSAGE)[keyof typeof WS_MESSAGE];

// --- Decimal precision helpers ---
export const PRICE_PRECISION: Record<InstrumentCategory, number> = {
  forex: 5,
  gold: 2,
  indices: 2,
  crypto: 2,
  synthetic: 2,
};

export const VOLUME_STEP = 0.01;
export const MIN_VOLUME = 0.01;
export const MAX_VOLUME = 100;

// --- Simulation defaults ---
export const SIMULATION = {
  DEFAULT_VOLATILITY: 0.0002,
  DEFAULT_DRIFT: 0,
  TICK_INTERVAL_MS: 1000,
  HEARTBEAT_INTERVAL_MS: 30000,
};
