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
