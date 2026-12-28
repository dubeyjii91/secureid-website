export function createAccountSecurityRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  // Async contract for route callers; the SQLite implementation remains synchronous
  // until the native PostgreSQL adapter is introduced.
  return {
    async getAccountSummary(userId) {
      const user = database.prepare("SELECT email, created_at AS createdAt, password_changed_at AS passwordChangedAt FROM users WHERE id = ?").get(userId);
      const recovery = database.prepare("SELECT COUNT(*) AS total, SUM(CASE WHEN used_at IS NULL THEN 1 ELSE 0 END) AS remaining, MAX(created_at) AS generatedAt FROM mfa_recovery_codes WHERE user_id = ?").get(userId);
      return { user, recovery };
    },
    async getDashboardData(userId, now) {
      const user = database.prepare("SELECT created_at AS createdAt,password_changed_at AS passwordChangedAt FROM users WHERE id=?").get(userId);
      const sessionCount = Number(database.prepare("SELECT COUNT(*) AS n FROM sessions WHERE user_id=? AND expires_at>?").get(userId, now).n || 0);
      const recovery = database.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN used_at IS NULL THEN 1 ELSE 0 END) AS remaining FROM mfa_recovery_codes WHERE user_id=?").get(userId);
      const shareRows = database.prepare("SELECT expires_at FROM secure_shares WHERE user_id=? AND revoked_at IS NULL").all(userId);
      const docs = database.prepare("SELECT COUNT(*) AS n FROM secure_documents WHERE user_id=? AND deleted_at IS NULL").get(userId);
      const privacy = database.prepare("SELECT security_alerts,login_notifications,share_notifications,analytics FROM privacy_settings WHERE user_id=?").get(userId);
      const wallet = database.prepare("SELECT locked FROM wallet_settings WHERE user_id=?").get(userId);
      return { user, sessionCount, recovery, activeShares: shareRows.filter((share) => Date.parse(share.expires_at) > now).length, docs, privacy, wallet };
    },
    async listNotifications(userId) {
      return database.prepare("SELECT id,type,title,message,created_at AS createdAt,read_at AS readAt FROM security_notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 50").all(userId);
    },
    async markNotificationRead(userId, notificationId, now) {
      return Number(database.prepare("UPDATE security_notifications SET read_at=? WHERE id=? AND user_id=?").run(now, notificationId, userId).changes || 0);
    },
    async getAuthMonitoring(userId, emailHash, since) {
      const failures = database.prepare("SELECT reason,COUNT(*) AS count FROM failed_auth_attempts WHERE email_hash=? AND created_at>? GROUP BY reason").all(emailHash, since);
      const events = database.prepare("SELECT event_type AS eventType,created_at AS createdAt,user_agent AS userAgent FROM security_events WHERE user_id=? AND event_type IN ('LOGIN_SUCCESS','LOGIN_FAILED','MFA_FAILED') ORDER BY created_at DESC LIMIT 20").all(userId);
      return { failures, events };
    },
    async getPrivacySettings(userId) {
      const row=database.prepare("SELECT security_alerts,login_notifications,share_notifications,analytics,updated_at AS updatedAt FROM privacy_settings WHERE user_id=?").get(userId);
      return row ? { ...row } : undefined;
    },
    async savePrivacySettings(userId, values, now) {
      database.prepare("INSERT INTO privacy_settings (user_id,security_alerts,login_notifications,share_notifications,analytics,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET security_alerts=excluded.security_alerts,login_notifications=excluded.login_notifications,share_notifications=excluded.share_notifications,analytics=excluded.analytics,updated_at=excluded.updated_at").run(userId, ...values, now);
    },
  };
}


export function createPostgresAccountSecurityRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL pool with query() is required.");
  }

  return {
    async getAccountSummary(userId) {
      const [user, recovery] = await Promise.all([
        pool.query('SELECT email,created_at AS "createdAt",password_changed_at AS "passwordChangedAt" FROM users WHERE id=$1', [userId]),
        pool.query('SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE used_at IS NULL) AS remaining,MAX(created_at) AS "generatedAt" FROM mfa_recovery_codes WHERE user_id=$1', [userId]),
      ]);
      return { user: user.rows[0] || null, recovery: recovery.rows[0] };
    },
    async getDashboardData(userId, now) {
      const [user, sessions, recovery, shares, docs, privacy, wallet] = await Promise.all([
        pool.query('SELECT created_at AS "createdAt",password_changed_at AS "passwordChangedAt" FROM users WHERE id=$1', [userId]),
        pool.query("SELECT COUNT(*) AS n FROM sessions WHERE user_id=$1 AND expires_at>$2", [userId, now]),
        pool.query("SELECT COUNT(*) AS total,COUNT(*) FILTER (WHERE used_at IS NULL) AS remaining FROM mfa_recovery_codes WHERE user_id=$1", [userId]),
        pool.query("SELECT expires_at FROM secure_shares WHERE user_id=$1 AND revoked_at IS NULL", [userId]),
        pool.query("SELECT COUNT(*) AS n FROM secure_documents WHERE user_id=$1 AND deleted_at IS NULL", [userId]),
        pool.query("SELECT security_alerts,login_notifications,share_notifications,analytics FROM privacy_settings WHERE user_id=$1", [userId]),
        pool.query("SELECT locked FROM wallet_settings WHERE user_id=$1", [userId]),
      ]);
      return {
        user: user.rows[0] || null,
        sessionCount: Number(sessions.rows[0]?.n || 0),
        recovery: recovery.rows[0],
        activeShares: shares.rows.filter((share) => Date.parse(share.expires_at) > now).length,
        docs: docs.rows[0],
        privacy: privacy.rows[0],
        wallet: wallet.rows[0],
      };
    },
    async listNotifications(userId) {
      const result = await pool.query('SELECT id,type,title,message,created_at AS "createdAt",read_at AS "readAt" FROM security_notifications WHERE user_id=$1 ORDER BY created_at DESC LIMIT 50', [userId]);
      return result.rows;
    },
    async markNotificationRead(userId, notificationId, now) {
      const result = await pool.query("UPDATE security_notifications SET read_at=$1 WHERE id=$2 AND user_id=$3", [now, notificationId, userId]);
      return Number(result.rowCount || 0);
    },
    async getAuthMonitoring(userId, emailHash, since) {
      const [failures, events] = await Promise.all([
        pool.query("SELECT reason,COUNT(*) AS count FROM failed_auth_attempts WHERE email_hash=$1 AND created_at>$2 GROUP BY reason", [emailHash, since]),
        pool.query('SELECT event_type AS "eventType",created_at AS "createdAt",user_agent AS "userAgent" FROM security_events WHERE user_id=$1 AND event_type IN (\'LOGIN_SUCCESS\',\'LOGIN_FAILED\',\'MFA_FAILED\') ORDER BY created_at DESC LIMIT 20', [userId]),
      ]);
      return { failures: failures.rows, events: events.rows };
    },
    async getPrivacySettings(userId) {
      const result = await pool.query('SELECT security_alerts,login_notifications,share_notifications,analytics,updated_at AS "updatedAt" FROM privacy_settings WHERE user_id=$1', [userId]);
      return result.rows[0];
    },
    async savePrivacySettings(userId, values, now) {
      await pool.query(
        "INSERT INTO privacy_settings(user_id,security_alerts,login_notifications,share_notifications,analytics,updated_at) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(user_id) DO UPDATE SET security_alerts=EXCLUDED.security_alerts,login_notifications=EXCLUDED.login_notifications,share_notifications=EXCLUDED.share_notifications,analytics=EXCLUDED.analytics,updated_at=EXCLUDED.updated_at",
        [userId, ...values, now],
      );
    },
  };
}
