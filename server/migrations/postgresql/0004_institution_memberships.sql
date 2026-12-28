-- PostgreSQL institution membership and effective-access foundation.
-- Prerequisites: core users(id) and institutions(id) tables must already exist.

CREATE TABLE IF NOT EXISTS institution_memberships (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('student', 'reviewer', 'institution_admin', 'read_only')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (institution_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_institution_memberships_user
  ON institution_memberships(user_id, status);
CREATE INDEX IF NOT EXISTS idx_institution_memberships_institution
  ON institution_memberships(institution_id, status);

CREATE TABLE IF NOT EXISTS institution_membership_role_grants (
  id TEXT PRIMARY KEY,
  membership_id TEXT NOT NULL REFERENCES institution_memberships(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('warden')),
  granted_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE (membership_id, role)
);

CREATE INDEX IF NOT EXISTS idx_membership_role_grants_membership
  ON institution_membership_role_grants(membership_id, role);

CREATE TABLE IF NOT EXISTS institution_staff_access (
  membership_id TEXT PRIMARY KEY REFERENCES institution_memberships(id) ON DELETE CASCADE,
  granted_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL
);
