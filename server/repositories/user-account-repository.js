export function createUserAccountRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  return {
    async findForLogin(email) {
      return database.prepare("SELECT id, email, password_hash FROM users WHERE email = ? COLLATE NOCASE").get(email);
    },
    async getAccountControl(userId) {
      return database.prepare("SELECT status FROM admin_account_controls WHERE user_id = ?").get(userId);
    },
    async getEmailVerificationState(userId) {
      return database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id = ?").get(userId);
    },
    async updateEffectiveRole(userId, role) {
      return Number(database.prepare("UPDATE users SET role = ? WHERE id = ?").run(role, userId).changes || 0);
    },
    async findByEmail(email) {
      return database.prepare("SELECT id, email FROM users WHERE email = ? COLLATE NOCASE LIMIT 1").get(email);
    },
    async createVerifiedStateIfMissing(userId, now) {
      database.prepare("INSERT OR IGNORE INTO email_verification_state (user_id, verified_at, created_at, updated_at) VALUES (?, ?, ?, ?)").run(userId, now, now, now);
    },
    async consumeEmailVerificationToken(tokenHash, now) {
      database.exec("BEGIN IMMEDIATE");
      try {
        const record = database.prepare("SELECT id, user_id, expires_at, used_at FROM email_verification_tokens WHERE token_hash = ? LIMIT 1").get(tokenHash);
        if (!record || record.used_at || Number(record.expires_at) <= now) {
          database.exec("ROLLBACK");
          return null;
        }
        const consumed = database.prepare("UPDATE email_verification_tokens SET used_at = ? WHERE id = ? AND used_at IS NULL AND expires_at > ?").run(now, record.id, now);
        if (Number(consumed.changes) !== 1) {
          database.exec("ROLLBACK");
          return null;
        }
        database.prepare("UPDATE email_verification_state SET verified_at = ?, updated_at = ? WHERE user_id = ?").run(now, now, record.user_id);
        database.exec("COMMIT");
        return { userId: record.user_id };
      } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
      }
    },
  };
}
