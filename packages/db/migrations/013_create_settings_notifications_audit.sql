-- 013: account settings, notifications, admin audit logs
CREATE TABLE IF NOT EXISTS account_settings (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL UNIQUE,
  chart_type TEXT NOT NULL DEFAULT 'candlestick' CHECK (chart_type IN ('candlestick', 'ohlc', 'line')),
  default_timeframe TEXT NOT NULL DEFAULT 'H1',
  show_ask_line INTEGER NOT NULL DEFAULT 1 CHECK (show_ask_line IN (0, 1)),
  show_volume INTEGER NOT NULL DEFAULT 1 CHECK (show_volume IN (0, 1)),
  one_click_trading INTEGER NOT NULL DEFAULT 0 CHECK (one_click_trading IN (0, 1)),
  notifications INTEGER NOT NULL DEFAULT 1 CHECK (notifications IN (0, 1)),
  updated_at INTEGER NOT NULL,
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  account_id TEXT,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
  created_at INTEGER NOT NULL,
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (account_id) REFERENCES demo_accounts(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id);
CREATE INDEX IF NOT EXISTS idx_notifications_user_read ON notifications(user_id, read);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id TEXT PRIMARY KEY,
  administrator_id TEXT NOT NULL,
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT,
  details TEXT NOT NULL DEFAULT '{}',
  created_at INTEGER NOT NULL,
  FOREIGN KEY (administrator_id) REFERENCES users(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_admin_audit_admin ON admin_audit_logs(administrator_id);
CREATE INDEX IF NOT EXISTS idx_admin_audit_action ON admin_audit_logs(action);
CREATE INDEX IF NOT EXISTS idx_admin_audit_created ON admin_audit_logs(created_at);
