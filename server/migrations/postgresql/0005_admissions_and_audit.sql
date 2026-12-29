-- Student admission requests and their immutable review history.
-- IDs and ISO-8601 timestamps remain TEXT to preserve the existing SQLite contract.
CREATE TABLE IF NOT EXISTS institution_admission_requests (
  id TEXT PRIMARY KEY,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  encrypted_application TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'submitted'
    CHECK (status IN ('submitted','needs_correction','approved','rejected','withdrawn')),
  review_note TEXT,
  reviewed_by TEXT REFERENCES users(id),
  consent_version TEXT NOT NULL DEFAULT 'student-admission-v1',
  consented_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admission_requests_institution_status
  ON institution_admission_requests(institution_id,status,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admission_requests_institution_created
  ON institution_admission_requests(institution_id,created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admission_requests_student
  ON institution_admission_requests(student_user_id,created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_admission_one_open_request
  ON institution_admission_requests(institution_id,student_user_id)
  WHERE status IN ('submitted','needs_correction');

CREATE TABLE IF NOT EXISTS institution_admission_audit (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES institution_admission_requests(id) ON DELETE CASCADE,
  institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  actor_user_id TEXT NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_admission_audit_request
  ON institution_admission_audit(request_id,created_at ASC);
