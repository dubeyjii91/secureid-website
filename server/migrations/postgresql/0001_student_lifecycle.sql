-- PostgreSQL migration 0001: student lifecycle domain.
-- Apply only to an isolated PostgreSQL database after prerequisite core tables exist.
-- IDs and timestamps retain the application's current TEXT/ISO-8601 representation.

CREATE TABLE IF NOT EXISTS institution_student_guardians (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  full_name TEXT NOT NULL,
  relationship TEXT NOT NULL CHECK (relationship IN ('parent','guardian','spouse','sibling','other')),
  email TEXT,
  phone TEXT,
  is_primary SMALLINT NOT NULL DEFAULT 0 CHECK (is_primary IN (0,1)),
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_student_guardians_student
  ON institution_student_guardians(institution_id,student_user_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_student_guardians_primary
  ON institution_student_guardians(institution_id,student_user_id) WHERE is_primary=1;

CREATE TABLE IF NOT EXISTS institution_student_status_history (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_user_id TEXT NOT NULL REFERENCES users(id),
  from_status TEXT NOT NULL,
  to_status TEXT NOT NULL,
  reason TEXT NOT NULL,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  changed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_student_status_history_student
  ON institution_student_status_history(institution_id,student_user_id,changed_at DESC);

CREATE TABLE IF NOT EXISTS institution_student_lifecycle_audit (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_user_id TEXT NOT NULL REFERENCES users(id),
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  entity_id TEXT,
  details_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
