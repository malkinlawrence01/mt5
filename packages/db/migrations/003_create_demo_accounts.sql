-- 003: demo accounts
CREATE TABLE IF NOT EXISTS demo_accounts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  login TEXT NOT NULL UNIQUE,
  server TEXT NOT NULL DEFAULT 'DemoServer',
  type TEXT NOT NULL DEFAULT 'demo' CHECK (type IN ('demo')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended', 'closed')),
  currency TEXT NOT NULL DEFAULT 'USD',
  leverage INTEGER NOT NULL DEFAULT 100 CHECK (leverage > 0),
  balance REAL NOT NULL DEFAULT 0,
  credit REAL NOT NULL DEFAULT 0,
  equity REAL NOT NULL DEFAULT 0,
  used_margin REAL NOT NULL DEFAULT 0,
  free_margin REAL NOT NULL DEFAULT 0,
  margin_level REAL,
  floating_pl REAL NOT NULL DEFAULT 0,
  realised_pl REAL NOT NULL DEFAULT 0,
  max_volume REAL NOT NULL DEFAULT 100 CHECK (max_volume > 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  last_trade_at INTEGER,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_demo_accounts_user_id ON demo_accounts(user_id);
CREATE INDEX IF NOT EXISTS idx_demo_accounts_login ON demo_accounts(login);
CREATE INDEX IF NOT EXISTS idx_demo_accounts_status ON demo_accounts(status);
