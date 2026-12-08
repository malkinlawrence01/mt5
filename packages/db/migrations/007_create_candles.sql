-- 007: candles (historical OHLC)
CREATE TABLE IF NOT EXISTS candles (
  id TEXT PRIMARY KEY,
  symbol TEXT NOT NULL,
  timeframe TEXT NOT NULL CHECK (timeframe IN ('M1','M5','M15','M30','H1','H4','D1','W1','MN1')),
  open REAL NOT NULL,
  high REAL NOT NULL,
  low REAL NOT NULL,
  close REAL NOT NULL,
  volume REAL NOT NULL DEFAULT 0,
  time INTEGER NOT NULL,
  created_at INTEGER NOT NULL,
  FOREIGN KEY (symbol) REFERENCES instruments(symbol) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_candles_symbol_tf_time ON candles(symbol, timeframe, time);
