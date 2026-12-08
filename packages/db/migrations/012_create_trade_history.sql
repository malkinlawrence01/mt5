-- 012: trade history (reporting snapshot of closed trades)
CREATE TABLE IF NOT EXISTS trade_history (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  position_id TEXT,
  order_id TEXT,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
  entry_price REAL NOT NULL,
  exit_price REAL,
  volume REAL NOT NULL,
  profit REAL NOT NULL DEFAULT 0,
  commission REAL NOT NULL DEFAULT 0,
  swap REAL NOT NULL DEFAULT 0,
  opened_at INTEGER NOT NULL,
  closed_at INTEGER NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('buy', 'sell')),
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (position_id) REFERENCES positions(id) ON DELETE SET NULL,
  FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_trade_history_account ON trade_history(account_id);
CREATE INDEX IF NOT EXISTS idx_trade_history_account_time ON trade_history(account_id, closed_at);
