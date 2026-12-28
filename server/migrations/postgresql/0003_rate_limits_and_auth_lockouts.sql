-- PostgreSQL rate limiting and authentication lockout persistence.
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hits BIGINT NOT NULL CHECK (hits >= 0),
  reset_at BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_reset_at_idx ON rate_limits (reset_at);

CREATE TABLE IF NOT EXISTS failed_auth_attempts (
  id TEXT PRIMARY KEY,
  email_hash TEXT NOT NULL,
  ip_hash TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS failed_auth_attempts_email_created_idx
  ON failed_auth_attempts (email_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS failed_auth_attempts_ip_created_idx
  ON failed_auth_attempts (ip_hash, created_at DESC);

CREATE TABLE IF NOT EXISTS auth_lockouts (
  email_hash TEXT PRIMARY KEY,
  failed_count BIGINT NOT NULL CHECK (failed_count >= 0),
  first_failed_at BIGINT NOT NULL,
  last_failed_at BIGINT NOT NULL,
  locked_until BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS auth_lockouts_locked_until_idx ON auth_lockouts (locked_until);
