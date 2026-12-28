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
  };
}
