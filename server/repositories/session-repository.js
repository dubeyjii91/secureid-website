export function createSessionRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  // The public methods are async so callers already await the repository boundary.
  // This SQLite adapter intentionally remains synchronous internally until the
  // PostgreSQL adapter and its transaction semantics are implemented.
  return {
    async create({ tokenHash, userId, expiresAt, createdAt, userAgent, ipHash, lastSeenAt }) {
      database.prepare(
        "INSERT INTO sessions (token_hash, user_id, expires_at, created_at, mfa_verified_until, trusted_until, user_agent, ip_hash, last_seen_at) VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?)"
      ).run(tokenHash, userId, expiresAt, createdAt, userAgent, ipHash, lastSeenAt);
    },
    async findForAuthentication(tokenHash) {
      return database.prepare(
        "SELECT s.token_hash, s.expires_at, s.mfa_verified_until, s.trusted_until, s.last_seen_at, u.id, u.email, u.role FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? LIMIT 1"
      ).get(tokenHash);
    },
    async deleteByTokenHash(tokenHash) {
      return Number(database.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash).changes || 0);
    },
    async deleteByUserId(userId) {
      return Number(database.prepare("DELETE FROM sessions WHERE user_id = ?").run(userId).changes || 0);
    },
    async touch(tokenHash, lastSeenAt) {
      return Number(database.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?").run(lastSeenAt, tokenHash).changes || 0);
    },
    async listForUser(userId) {
      return database.prepare(
        "SELECT token_hash AS tokenHash, created_at AS createdAt, last_seen_at AS lastSeenAt, expires_at AS expiresAt, trusted_until AS trustedUntil, user_agent AS userAgent FROM sessions WHERE user_id = ? ORDER BY last_seen_at DESC, created_at DESC"
      ).all(userId);
    },
    async listTokenHashesForUser(userId) {
      return database.prepare("SELECT token_hash FROM sessions WHERE user_id = ?").all(userId);
    },
    async revokeByTokenHashAndUser(tokenHash, userId) {
      return Number(database.prepare("DELETE FROM sessions WHERE token_hash = ? AND user_id = ?").run(tokenHash, userId).changes || 0);
    },
    async revokeOthers(userId, currentTokenHash) {
      return Number(database.prepare("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?").run(userId, currentTokenHash).changes || 0);
    },
    async deleteExpired(now) {
      return Number(database.prepare("DELETE FROM sessions WHERE expires_at <= ?").run(now).changes || 0);
    },
  };
}
