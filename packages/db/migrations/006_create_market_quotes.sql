-- 006: market quotes (latest tick per symbol)
CREATE TABLE IF NOT EXISTS market_quotes (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  bid REAL NOT NULL,
  ask REAL NOT NULL,
  spread REAL NOT NULL,
  timestamp INTEGER NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('real', 'simulated')),
  FOREIGN KEY (symbol) REFERENCES instruments(symbol) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_market_quotes_symbol_ts ON market_quotes(symbol, timestamp DESC);
