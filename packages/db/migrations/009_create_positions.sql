-- 009: positions
CREATE TABLE IF NOT EXISTS positions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  symbol TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('buy', 'sell')),
  volume REAL NOT NULL CHECK (volume > 0),
  open_price REAL NOT NULL,
  current_price REAL NOT NULL,
  stop_loss REAL,
  take_profit REAL,
  profit REAL NOT NULL DEFAULT 0,
  commission REAL NOT NULL DEFAULT 0,
  swap REAL NOT NULL DEFAULT 0,
  used_margin REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'partial')),
  opened_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  closed_at INTEGER,
  close_price REAL,
  close_profit REAL,
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_positions_account ON positions(account_id);
CREATE INDEX IF NOT EXISTS idx_positions_account_status ON positions(account_id, status);
