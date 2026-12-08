-- 010: deals (executed trades)
CREATE TABLE IF NOT EXISTS deals (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  position_id TEXT,
  order_id TEXT,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
  entry_price REAL NOT NULL,
  exit_price REAL,
  volume REAL NOT NULL CHECK (volume > 0),
  profit REAL NOT NULL DEFAULT 0,
  commission REAL NOT NULL DEFAULT 0,
  swap REAL NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL,
  closed_at INTEGER,
  type TEXT NOT NULL CHECK (type IN ('buy', 'sell', 'balance', 'credit', 'commission', 'swap')),
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (position_id) REFERENCES positions(id) ON DELETE SET NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_deals_account ON deals(account_id);
CREATE INDEX IF NOT EXISTS idx_deals_account_time ON deals(account_id, opened_at);
CREATE INDEX IF NOT EXISTS idx_deals_position ON deals(position_id);
