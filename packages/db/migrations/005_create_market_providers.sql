-- 005: market providers (configured external data providers)
CREATE TABLE IF NOT EXISTS market_providers (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('rest', 'websocket', 'fix')),
  base_url TEXT,
  api_key_encrypted TEXT,       -- store only encrypted reference, never plaintext
  secret_encrypted TEXT,
  symbol_mapping TEXT,          -- JSON mapping provider symbol -> internal symbol
  rate_limit_per_min INTEGER DEFAULT 60,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_market_providers_type ON market_providers(type);
CREATE INDEX IF NOT EXISTS idx_market_providers_active ON market_providers(is_active);
