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

export function createPostgresSessionRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL pool with query() is required.");
  }

  function changes(result) {
    return Number(result.rowCount || 0);
  }

  return {
    async create({ tokenHash, userId, expiresAt, createdAt, userAgent, ipHash, lastSeenAt }) {
      await pool.query(
        "INSERT INTO sessions (token_hash,user_id,expires_at,created_at,mfa_verified_until,trusted_until,user_agent,ip_hash,last_seen_at) VALUES ($1,$2,$3,$4,0,0,$5,$6,$7)",
        [tokenHash,userId,expiresAt,createdAt,userAgent,ipHash,lastSeenAt]
      );
    },
    async findForAuthentication(tokenHash) {
      const result=await pool.query(
        "SELECT s.token_hash,s.expires_at,s.mfa_verified_until,s.trusted_until,s.last_seen_at,u.id,u.email,u.role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=$1 LIMIT 1",
        [tokenHash]
      );
      return result.rows[0] || null;
    },
    async deleteByTokenHash(tokenHash) {
      return changes(await pool.query("DELETE FROM sessions WHERE token_hash=$1",[tokenHash]));
    },
    async deleteByUserId(userId) {
      return changes(await pool.query("DELETE FROM sessions WHERE user_id=$1",[userId]));
    },
    async touch(tokenHash,lastSeenAt) {
      return changes(await pool.query("UPDATE sessions SET last_seen_at=$1 WHERE token_hash=$2",[lastSeenAt,tokenHash]));
    },
    async listForUser(userId) {
      const result=await pool.query(
        'SELECT token_hash AS "tokenHash",created_at AS "createdAt",last_seen_at AS "lastSeenAt",expires_at AS "expiresAt",trusted_until AS "trustedUntil",user_agent AS "userAgent" FROM sessions WHERE user_id=$1 ORDER BY last_seen_at DESC NULLS LAST,created_at DESC',
        [userId]
      );
      return result.rows;
    },
    async listTokenHashesForUser(userId) {
      const result=await pool.query("SELECT token_hash FROM sessions WHERE user_id=$1",[userId]);
      return result.rows;
    },
    async revokeByTokenHashAndUser(tokenHash,userId) {
      return changes(await pool.query("DELETE FROM sessions WHERE token_hash=$1 AND user_id=$2",[tokenHash,userId]));
    },
    async revokeOthers(userId,currentTokenHash) {
      return changes(await pool.query("DELETE FROM sessions WHERE user_id=$1 AND token_hash<>$2",[userId,currentTokenHash]));
    },
    async deleteExpired(now) {
      return changes(await pool.query("DELETE FROM sessions WHERE expires_at<=$1",[now]));
    },
  };
}

