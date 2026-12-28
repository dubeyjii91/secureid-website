export function createAuthLockoutRepository(database) {
  if (!database || typeof database.prepare !== "function" || typeof database.exec !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  return {
    async get(emailHash) {
      return database.prepare("SELECT failed_count,first_failed_at,last_failed_at,locked_until FROM auth_lockouts WHERE email_hash=?").get(emailHash);
    },
    async recordFailure({ id, emailHash, ipHash, now, reason, windowMs, threshold, lockDurationMs }) {
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("INSERT INTO failed_auth_attempts (id,email_hash,ip_hash,created_at,reason) VALUES (?,?,?,?,?)").run(id,emailHash,ipHash,now,reason);
        const existing = database.prepare("SELECT failed_count,first_failed_at,last_failed_at,locked_until FROM auth_lockouts WHERE email_hash=?").get(emailHash);
        let count = Number(existing?.failed_count || 0);
        const first = Number(existing?.first_failed_at || 0);
        if (!first || now - first > windowMs) count = 0;
        count += 1;
        const lockedUntil = count >= threshold ? now + lockDurationMs : Number(existing?.locked_until || 0);
        database.prepare("INSERT INTO auth_lockouts(email_hash,failed_count,first_failed_at,last_failed_at,locked_until) VALUES(?,?,?,?,?) ON CONFLICT(email_hash) DO UPDATE SET failed_count=excluded.failed_count,first_failed_at=excluded.first_failed_at,last_failed_at=excluded.last_failed_at,locked_until=excluded.locked_until").run(emailHash,count,first && now-first <= windowMs ? first : now,now,lockedUntil);
        database.exec("COMMIT");
        return { count, lockedUntil };
      } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
      }
    },
    async clear(emailHash) {
      return Number(database.prepare("DELETE FROM auth_lockouts WHERE email_hash=?").run(emailHash).changes || 0);
    },
  };
}
