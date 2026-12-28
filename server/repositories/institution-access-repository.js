export function createInstitutionAccessRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A synchronous SQLite-compatible database is required.");
  }

  // Async repository contract; this adapter intentionally retains synchronous
  // SQLite execution until the native PostgreSQL adapter is added.
  return {
    async getMembership(userId, institutionId) {
      if (!userId || !institutionId) return undefined;
      return database.prepare(`
        SELECT m.id, m.institution_id, m.role AS baseRole, m.status,
          CASE
            WHEN EXISTS (SELECT 1 FROM institution_membership_role_grants g
              WHERE g.membership_id=m.id AND g.role='warden')
              AND m.role!='institution_admin' THEN 'warden'
            WHEN EXISTS (SELECT 1 FROM institution_staff_access s
              WHERE s.membership_id=m.id) THEN 'staff'
            ELSE m.role
          END AS role,
          EXISTS (SELECT 1 FROM institution_membership_role_grants g
            WHERE g.membership_id=m.id AND g.role='warden') AS hasWardenRole
        FROM institution_memberships m
        WHERE m.user_id=? AND m.institution_id=? LIMIT 1
      `).get(userId, institutionId);
    },
  };
}

export function createPostgresInstitutionAccessRepository(pool) {
  if (!pool || typeof pool.query !== "function") {
    throw new TypeError("A PostgreSQL pool with query() is required.");
  }

  return {
    async getMembership(userId, institutionId) {
      if (!userId || !institutionId) return undefined;
      const result = await pool.query(`
        SELECT
          m.id,
          m.institution_id,
          m.role AS "baseRole",
          m.status,
          CASE
            WHEN EXISTS (
              SELECT 1 FROM institution_membership_role_grants g
              WHERE g.membership_id = m.id AND g.role = 'warden'
            ) AND m.role <> 'institution_admin' THEN 'warden'
            WHEN EXISTS (
              SELECT 1 FROM institution_staff_access s
              WHERE s.membership_id = m.id
            ) THEN 'staff'
            ELSE m.role
          END AS role,
          EXISTS (
            SELECT 1 FROM institution_membership_role_grants g
            WHERE g.membership_id = m.id AND g.role = 'warden'
          ) AS "hasWardenRole"
        FROM institution_memberships m
        WHERE m.user_id = $1 AND m.institution_id = $2
        LIMIT 1
      `, [userId, institutionId]);
      return result.rows[0];
    },
  };
}
