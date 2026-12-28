-- PostgreSQL session storage.
-- Prerequisites: users(id) must exist before this migration is applied.
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  mfa_verified_until BIGINT NOT NULL DEFAULT 0,
  trusted_until BIGINT NOT NULL DEFAULT 0,
  user_agent TEXT,
  ip_hash TEXT,
  last_seen_at BIGINT
);

CREATE INDEX IF NOT EXISTS sessions_user_last_seen_idx
  ON sessions (user_id, last_seen_at DESC NULLS LAST, created_at DESC);

CREATE INDEX IF NOT EXISTS sessions_expiry_idx
  ON sessions (expires_at);
