import crypto from "node:crypto";

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clean = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });
const STATUSES = new Set(["draft", "submitted", "under_review", "correction_required", "approved", "rejected", "disbursed", "withdrawn"]);

export function registerScholarshipTracker({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, encrypt, decrypt }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS scholarship_application_records (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      encrypted_details TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('draft','submitted','under_review','correction_required','approved','rejected','disbursed','withdrawn')),
      consent_version TEXT NOT NULL,
      consented_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_records_user_updated ON scholarship_application_records(user_id, updated_at DESC);
    CREATE TABLE IF NOT EXISTS scholarship_application_audit (
      id TEXT PRIMARY KEY,
      record_id TEXT NOT NULL REFERENCES scholarship_application_records(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_audit_record ON scholarship_application_audit(record_id, created_at ASC);
  `);

  const ownRecord = (recordId, userId) => database.prepare(
    "SELECT id,user_id,status,encrypted_details,consented_at,consent_version,created_at,updated_at FROM scholarship_application_records WHERE id=? AND user_id=?"
  ).get(recordId, userId);

  const present = row => {
    let details = {};
    try { details = decrypt(JSON.parse(row.encrypted_details)); } catch {}
    const { encrypted_details, user_id, ...safe } = row;
    return { ...safe, ...details, statusReportedBy: "you" };
  };

  app.get("/api/scholarships/applications", requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      const rows = database.prepare(
        "SELECT id,user_id,status,encrypted_details,consented_at,consent_version,created_at,updated_at FROM scholarship_application_records WHERE user_id=? ORDER BY updated_at DESC LIMIT 100"
      ).all(req.user.id);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, applications: rows.map(present) });
    } catch (error) { next(error); }
  });

  app.post("/api/scholarships/applications", enforceSameOrigin, requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      if (req.body?.consent !== true) return fail(res, 400, "Confirm the scholarship-tracker-v1 consent before saving.");
      const scheme = clean(req.body?.scheme, 160);
      const portalUrl = clean(req.body?.portalUrl, 500);
      const academicYear = clean(req.body?.academicYear, 32);
      const applicationReference = clean(req.body?.applicationReference, 120);
      const submittedAt = clean(req.body?.submittedAt, 32);
      const status = clean(req.body?.status, 32);
      const notes = clean(req.body?.notes, 500);
      if (!scheme || !academicYear || !status) return fail(res, 400, "Scheme, academic year and status are required.");
      if (!STATUSES.has(status)) return fail(res, 400, "Choose a supported self-reported application status.");
      if (portalUrl) {
        try {
          const parsed = new URL(portalUrl);
          if (parsed.protocol !== "https:" || !parsed.hostname) return fail(res, 400, "Use the official portal's HTTPS address.");
        } catch { return fail(res, 400, "Enter a valid HTTPS portal address."); }
      }
      if (submittedAt && !/^\d{4}-\d{2}-\d{2}$/.test(submittedAt)) return fail(res, 400, "Enter the submission date in YYYY-MM-DD format.");
      const timestamp = now();
      const recordId = id();
      const details = { scheme, portalUrl, academicYear, applicationReference, submittedAt, notes };
      const encrypted = JSON.stringify(encrypt(details));
      database.prepare(`
        INSERT INTO scholarship_application_records
          (id,user_id,encrypted_details,status,consent_version,consented_at,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?)
      `).run(recordId, req.user.id, encrypted, status, "scholarship-tracker-v1", timestamp, timestamp, timestamp);
      database.prepare(`
        INSERT INTO scholarship_application_audit(id,record_id,user_id,action,to_status,created_at)
        VALUES(?,?,?,?,?,?)
      `).run(id(), recordId, req.user.id, "created", status, timestamp);
      res.setHeader("Cache-Control", "private, no-store");
      return res.status(201).json({ success: true, application: { id: recordId, ...details, status, statusReportedBy: "you", consentVersion: "scholarship-tracker-v1", consentedAt: timestamp, createdAt: timestamp, updatedAt: timestamp } });
    } catch (error) { next(error); }
  });

  app.patch("/api/scholarships/applications/:recordId", enforceSameOrigin, requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      const recordId = clean(req.params.recordId, 128);
      const row = ownRecord(recordId, req.user.id);
      if (!row) return fail(res, 404, "Scholarship application record not found.");
      const nextStatus = clean(req.body?.status, 32);
      if (!STATUSES.has(nextStatus)) return fail(res, 400, "Choose a supported self-reported application status.");
      const previous = present(row);
      const details = {
        scheme: clean(req.body?.scheme ?? previous.scheme, 160),
        portalUrl: clean(req.body?.portalUrl ?? previous.portalUrl, 500),
        academicYear: clean(req.body?.academicYear ?? previous.academicYear, 32),
        applicationReference: clean(req.body?.applicationReference ?? previous.applicationReference, 120),
        submittedAt: clean(req.body?.submittedAt ?? previous.submittedAt, 32),
        notes: clean(req.body?.notes ?? previous.notes, 500)
      };
      if (!details.scheme || !details.academicYear) return fail(res, 400, "Scheme and academic year are required.");
      if (details.portalUrl) {
        try {
          const parsed = new URL(details.portalUrl);
          if (parsed.protocol !== "https:" || !parsed.hostname) return fail(res, 400, "Use the official portal's HTTPS address.");
        } catch { return fail(res, 400, "Enter a valid HTTPS portal address."); }
      }
      if (details.submittedAt && !/^\d{4}-\d{2}-\d{2}$/.test(details.submittedAt)) return fail(res, 400, "Enter the submission date in YYYY-MM-DD format.");
      const timestamp = now();
      database.prepare("UPDATE scholarship_application_records SET encrypted_details=?,status=?,updated_at=? WHERE id=? AND user_id=?")
        .run(JSON.stringify(encrypt(details)), nextStatus, timestamp, recordId, req.user.id);
      if (row.status !== nextStatus) {
        database.prepare("INSERT INTO scholarship_application_audit(id,record_id,user_id,action,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(id(), recordId, req.user.id, "status_changed", row.status, nextStatus, timestamp);
      }
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, application: { id: recordId, ...details, status: nextStatus, statusReportedBy: "you", updatedAt: timestamp } });
    } catch (error) { next(error); }
  });

  app.delete("/api/scholarships/applications/:recordId", enforceSameOrigin, requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      const recordId = clean(req.params.recordId, 128);
      const row = ownRecord(recordId, req.user.id);
      if (!row) return fail(res, 404, "Scholarship application record not found.");
      const timestamp = now();
      database.prepare("UPDATE scholarship_application_records SET status='withdrawn',updated_at=? WHERE id=? AND user_id=?")
        .run(timestamp, recordId, req.user.id);
      database.prepare("INSERT INTO scholarship_application_audit(id,record_id,user_id,action,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(id(), recordId, req.user.id, "withdrawn", row.status, "withdrawn", timestamp);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true });
    } catch (error) { next(error); }
  });
}
