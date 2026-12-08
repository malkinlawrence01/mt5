-- 011: account ledger
CREATE TABLE IF NOT EXISTS account_ledger (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('deposit', 'withdrawal', 'trade_profit', 'trade_loss', 'commission', 'swap', 'adjustment')),
  amount REAL NOT NULL,
  balance_after REAL NOT NULL,
  description TEXT NOT NULL,
  reference_id TEXT,
  created_by TEXT,
  reason TEXT,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE,
  FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_account_ledger_account ON account_ledger(account_id);
CREATE INDEX IF NOT EXISTS idx_account_ledger_account_time ON account_ledger(account_id, created_at);
