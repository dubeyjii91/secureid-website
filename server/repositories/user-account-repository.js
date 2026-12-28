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


export function createPostgresUserAccountRepository(pool) {
  if (!pool || typeof pool.query !== "function" || typeof pool.connect !== "function") {
    throw new TypeError("A PostgreSQL pool with query() and connect() is required.");
  }

  async function transaction(work) {
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch {}
      throw error;
    } finally {
      client.release();
    }
  }

  return {
    async findForLogin(email) {
      const result = await pool.query("SELECT id,email,password_hash FROM users WHERE lower(email)=lower($1) LIMIT 1", [email]);
      return result.rows[0] || null;
    },
    async getAccountControl(userId) {
      const result = await pool.query("SELECT status FROM admin_account_controls WHERE user_id=$1", [userId]);
      return result.rows[0];
    },
    async getEmailVerificationState(userId) {
      const result = await pool.query("SELECT verified_at FROM email_verification_state WHERE user_id=$1", [userId]);
      return result.rows[0];
    },
    async updateEffectiveRole(userId, role) {
      const result = await pool.query("UPDATE users SET role=$1 WHERE id=$2", [role, userId]);
      return Number(result.rowCount || 0);
    },
    async findByEmail(email) {
      const result = await pool.query("SELECT id,email FROM users WHERE lower(email)=lower($1) LIMIT 1", [email]);
      return result.rows[0] || null;
    },
    async createVerifiedStateIfMissing(userId, now) {
      await pool.query("INSERT INTO email_verification_state(user_id,verified_at,created_at,updated_at) VALUES($1,$2,$2,$2) ON CONFLICT(user_id) DO NOTHING", [userId, now]);
    },
    async consumeEmailVerificationToken(tokenHash, now) {
      return transaction(async (client) => {
        const selected = await client.query("SELECT id,user_id,expires_at,used_at FROM email_verification_tokens WHERE token_hash=$1 LIMIT 1 FOR UPDATE", [tokenHash]);
        const record = selected.rows[0];
        if (!record || record.used_at != null || Number(record.expires_at) <= now) return null;
        const consumed = await client.query("UPDATE email_verification_tokens SET used_at=$1 WHERE id=$2 AND used_at IS NULL AND expires_at>$1", [now, record.id]);
        if (Number(consumed.rowCount || 0) !== 1) return null;
        await client.query("UPDATE email_verification_state SET verified_at=$1,updated_at=$1 WHERE user_id=$2", [now, record.user_id]);
        return { userId: record.user_id };
      });
    },
  };
}
