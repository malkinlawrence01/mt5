-- 008: orders
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('market', 'pending')),
  execution TEXT NOT NULL CHECK (execution IN ('market', 'buy_limit', 'sell_limit', 'buy_stop', 'sell_stop')),
  direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
  volume REAL NOT NULL CHECK (volume > 0),
  price REAL NOT NULL,
  stop_loss REAL,
  take_profit REAL,
  expiry INTEGER,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'pending', 'active', 'partial', 'filled', 'cancelled', 'rejected', 'expired')),
  filled_volume REAL NOT NULL DEFAULT 0,
  average_price REAL,
  commission REAL NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  activated_at INTEGER,
  closed_at INTEGER,
  idempotency_key TEXT UNIQUE,
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_orders_account ON orders(account_id);
CREATE INDEX IF NOT EXISTS idx_orders_account_status ON orders(account_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_idempotency ON orders(idempotency_key);
