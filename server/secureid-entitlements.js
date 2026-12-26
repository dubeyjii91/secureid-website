import crypto from "node:crypto";

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const clean = (value, max = 180) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message, code) => res.status(status).json({ success: false, ...(code ? { code } : {}), message });

export function getInstitutionStorageEntitlement(database, userId) {
  const memberships = database.prepare(`
    SELECT i.id AS institutionId, i.name AS institutionName,
      s.plan_key AS planKey, p.storage_quota_bytes AS quotaBytes
    FROM institution_memberships m
    JOIN institutions i ON i.id=m.institution_id
    JOIN institution_subscriptions s ON s.institution_id=i.id
    LEFT JOIN secureid_plan_catalog p ON p.plan_key=s.plan_key
    WHERE m.user_id=? AND m.status='active'
      AND (s.status='pilot' OR s.status='active')
      AND (s.starts_at IS NULL OR s.starts_at='' OR s.starts_at<=?)
      AND (s.ends_at IS NULL OR s.ends_at='' OR s.ends_at>?)
    ORDER BY i.id
  `).all(userId, now(), now());

  // A user attached to multiple institutions has no unambiguous shared quota.
  // Preserve existing uploads until an explicit institution-selection workflow exists.
  if (memberships.length !== 1) {
    return { institution: null, ambiguousMemberships: memberships.length > 1, quotaBytes: null, usedBytes: 0 };
  }

  const institution = memberships[0];
  const quotaBytes = institution.quotaBytes === null || institution.quotaBytes === undefined
    ? null : Number(institution.quotaBytes);
  const used = database.prepare(`
    SELECT COUNT(DISTINCT d.id) AS documents, COALESCE(SUM(d.size_bytes),0) AS bytes
    FROM secure_documents d
    JOIN institution_memberships m ON m.user_id=d.user_id AND m.institution_id=? AND m.status='active'
    WHERE d.deleted_at IS NULL
  `).get(institution.institutionId);

  return {
    institution: { id: institution.institutionId, name: institution.institutionName, planKey: institution.planKey },
    ambiguousMemberships: false,
    quotaBytes: Number.isSafeInteger(quotaBytes) && quotaBytes > 0 ? quotaBytes : null,
    usedBytes: Number(used.bytes || 0),
    documents: Number(used.documents || 0)
  };
}

export function registerSecureIdEntitlements({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin }) {
  try {
    database.exec("ALTER TABLE secureid_plan_catalog ADD COLUMN storage_quota_bytes INTEGER CHECK(storage_quota_bytes IS NULL OR storage_quota_bytes > 0)");
  } catch (error) {
    if (!String(error?.message || "").includes("duplicate column name")) throw error;
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS secureid_entitlements_audit (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_secureid_entitlements_audit_created ON secureid_entitlements_audit(created_at DESC);
    CREATE TABLE IF NOT EXISTS secureid_institution_admission_fee_terms (
      institution_id TEXT PRIMARY KEY REFERENCES institutions(id) ON DELETE CASCADE,
      amount_paise INTEGER CHECK(amount_paise IS NULL OR amount_paise > 0),
      terms_reference TEXT,
      agreed_by_owner INTEGER NOT NULL DEFAULT 0 CHECK(agreed_by_owner IN (0,1)),
      updated_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS secureid_admission_fee_assessments (
      id TEXT PRIMARY KEY,
      admission_request_id TEXT NOT NULL UNIQUE REFERENCES institution_admission_requests(id) ON DELETE CASCADE,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      student_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      bill_to TEXT NOT NULL DEFAULT 'institution' CHECK(bill_to='institution'),
      amount_paise INTEGER CHECK(amount_paise IS NULL OR amount_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK(currency='INR'),
      status TEXT NOT NULL CHECK(status IN ('awaiting_terms','pending','paid','void')),
      terms_reference TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admission_fee_assessments_institution ON secureid_admission_fee_assessments(institution_id,status,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_admission_fee_assessments_student ON secureid_admission_fee_assessments(student_user_id,created_at DESC);
    DROP TRIGGER IF EXISTS trg_secureid_admission_fee_assessment;
    CREATE TRIGGER trg_secureid_admission_fee_assessment
    AFTER UPDATE OF status ON institution_admission_requests
    WHEN NEW.status='approved' AND OLD.status IN ('submitted','needs_correction')
    BEGIN
      INSERT OR IGNORE INTO secureid_admission_fee_assessments
        (id,admission_request_id,institution_id,student_user_id,bill_to,amount_paise,status,terms_reference,created_at,updated_at)
      SELECT lower(hex(randomblob(16))),NEW.id,NEW.institution_id,NEW.student_user_id,'institution',
        CASE WHEN t.agreed_by_owner=1 THEN t.amount_paise ELSE NULL END,
        CASE WHEN t.agreed_by_owner=1 AND t.amount_paise IS NOT NULL THEN 'pending' ELSE 'awaiting_terms' END,
        CASE WHEN t.agreed_by_owner=1 THEN t.terms_reference ELSE NULL END,
        NEW.updated_at,NEW.updated_at
      FROM (SELECT 1) seed
      LEFT JOIN secureid_institution_admission_fee_terms t ON t.institution_id=NEW.institution_id;
    END;
    DROP TRIGGER IF EXISTS trg_secureid_admission_fee_assessment_audit;
    CREATE TRIGGER trg_secureid_admission_fee_assessment_audit
    AFTER INSERT ON secureid_admission_fee_assessments
    BEGIN
      INSERT INTO secureid_entitlements_audit(id,actor_user_id,action,entity_type,entity_id,details_json,created_at)
      VALUES(lower(hex(randomblob(16))),NULL,'admission_fee_assessment_created','admission_fee_assessment',NEW.id,
        json_object('admissionRequestId',NEW.admission_request_id,'institutionId',NEW.institution_id,'billTo',NEW.bill_to,'status',NEW.status),
        NEW.created_at);
    END;
  `);

  function ownerOnly(req, res, next) {
    if (req.user?.role !== "owner") return fail(res, 403, "SecureID Owner access is required.");
    return requireMfaProduction(req, res, next);
  }

  app.get("/api/storage/usage", requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      const personal = database.prepare("SELECT COUNT(*) AS documents,COALESCE(SUM(size_bytes),0) AS bytes FROM secure_documents WHERE user_id=? AND deleted_at IS NULL").get(req.user.id);
      const entitlement = getInstitutionStorageEntitlement(database, req.user.id);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({
        success: true,
        personal: { documents: Number(personal.documents || 0), usedBytes: Number(personal.bytes || 0) },
        institution: entitlement.institution,
        institutionStorage: entitlement.institution ? {
          documents: entitlement.documents,
          usedBytes: entitlement.usedBytes,
          quotaBytes: entitlement.quotaBytes,
          remainingBytes: entitlement.quotaBytes === null ? null : Math.max(0, entitlement.quotaBytes - entitlement.usedBytes),
          enforcement: entitlement.quotaBytes === null ? "not_configured" : "enforced"
        } : null,
        ambiguousMemberships: entitlement.ambiguousMemberships,
        perFileUploadLimitBytes: 10 * 1024 * 1024,
        billingEnabled: false
      });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/monetization/plans/:planKey/storage-quota", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const planKey = clean(req.params.planKey, 40);
      const raw = req.body?.quotaBytes;
      const quotaBytes = raw === null ? null : Number(raw);
      if (raw !== null && (!Number.isSafeInteger(quotaBytes) || quotaBytes < 1048576 || quotaBytes > Number.MAX_SAFE_INTEGER)) {
        return fail(res, 400, "Storage quota must be null (unlimited/not configured) or a whole number of bytes of at least 1 MiB.");
      }
      const plan = database.prepare("SELECT plan_key FROM secureid_plan_catalog WHERE plan_key=?").get(planKey);
      if (!plan) return fail(res, 404, "Plan was not found.");
      const timestamp=now();
      database.prepare("UPDATE secureid_plan_catalog SET storage_quota_bytes=?,updated_at=? WHERE plan_key=?")
        .run(quotaBytes, timestamp, planKey);
      database.prepare("INSERT INTO secureid_entitlements_audit(id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(id(),req.user.id,"storage_quota_updated","plan",planKey,JSON.stringify({quotaBytes}),timestamp);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, planKey, quotaBytes, enforcement: quotaBytes === null ? "not_configured" : "enforced", billingEnabled: false });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/monetization/institutions/:institutionId/admission-fee-terms", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const institutionId = clean(req.params.institutionId, 128);
      const institution = database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if (!institution) return fail(res, 404, "Institution was not found.");
      const terms = database.prepare("SELECT amount_paise AS amountPaise,terms_reference AS termsReference,agreed_by_owner AS agreedByOwner,updated_at AS updatedAt FROM secureid_institution_admission_fee_terms WHERE institution_id=?").get(institutionId);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, institution, terms: terms ? { ...terms, amountPaise: terms.amountPaise === null ? null : Number(terms.amountPaise), agreedByOwner: Boolean(terms.agreedByOwner) } : null, billingEnabled: false });
    } catch (error) { next(error); }
  });

  app.put("/api/admin/monetization/institutions/:institutionId/admission-fee-terms", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const institutionId = clean(req.params.institutionId, 128);
      if (!database.prepare("SELECT 1 FROM institutions WHERE id=?").get(institutionId)) return fail(res, 404, "Institution was not found.");
      const amountPaise = Number(req.body?.amountPaise);
      const termsReference = clean(req.body?.termsReference, 160);
      const agreed = req.body?.agreed === true;
      if (!agreed || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 100000000000 || !termsReference) {
        return fail(res, 400, "An explicit owner confirmation, positive INR amount in paise and institution agreement reference are required.");
      }
      const timestamp = now();
      database.prepare(`
        INSERT INTO secureid_institution_admission_fee_terms(institution_id,amount_paise,terms_reference,agreed_by_owner,updated_by,updated_at)
        VALUES(?,?,?,1,?,?)
        ON CONFLICT(institution_id) DO UPDATE SET amount_paise=excluded.amount_paise,terms_reference=excluded.terms_reference,agreed_by_owner=1,updated_by=excluded.updated_by,updated_at=excluded.updated_at
      `).run(institutionId, amountPaise, termsReference, req.user.id, timestamp);
      const changed = database.prepare(`
        UPDATE secureid_admission_fee_assessments
        SET amount_paise=?,status='pending',terms_reference=?,updated_at=?
        WHERE institution_id=? AND status='awaiting_terms'
      `).run(amountPaise, termsReference, timestamp, institutionId);
      database.prepare("INSERT INTO secureid_entitlements_audit(id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(id(),req.user.id,"admission_fee_terms_configured","institution",institutionId,JSON.stringify({amountPaise,termsReference,assessmentsUpdated:changed.changes}),timestamp);
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, institutionId, amountPaise, currency: "INR", termsReference, assessmentsUpdated: changed.changes, billingEnabled: false, collectionEnabled: false });
    } catch (error) { next(error); }
  });

  app.patch("/api/admin/monetization/admission-fee-assessments/:assessmentId", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const assessmentId = clean(req.params.assessmentId, 128);
      const status = clean(req.body?.status, 20);
      if (!["paid", "void"].includes(status)) return fail(res, 400, "A pending admission fee assessment can only be marked paid or void.");
      const assessment = database.prepare(`
        SELECT id,status,institution_id AS institutionId,student_user_id AS studentUserId,
          amount_paise AS amountPaise,admission_request_id AS admissionRequestId,terms_reference AS termsReference
        FROM secureid_admission_fee_assessments WHERE id=?
      `).get(assessmentId);
      if (!assessment) return fail(res, 404, "Admission fee assessment was not found.");
      if (assessment.status !== "pending") return fail(res, 409, "Only pending admission fee assessments can be settled or voided.");
      const amountPaise = Number(assessment.amountPaise);
      if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0) return fail(res, 409, "This assessment has no valid agreed amount and cannot be settled.");
      const timestamp = now();
      const ledgerEntryId = status === "paid" ? id() : null;
      database.exec("BEGIN IMMEDIATE");
      try {
        const changed = database.prepare(`
          UPDATE secureid_admission_fee_assessments SET status=?,updated_at=?
          WHERE id=? AND status='pending'
        `).run(status, timestamp, assessmentId);
        if (changed.changes !== 1) {
          database.exec("ROLLBACK");
          return fail(res, 409, "Admission fee assessment was updated by another request.");
        }
        if (status === "paid") {
          database.prepare(`
            INSERT INTO secureid_financial_entries
              (id,category,status,amount_paise,currency,institution_id,student_user_id,reference,description,idempotency_key,created_by,created_at,paid_at)
            VALUES(?,'admission_service_fee','paid',?,'INR',?,?,?,?,?,?,?,?)
          `).run(ledgerEntryId, amountPaise, assessment.institutionId, assessment.studentUserId,
            assessment.termsReference, "Manually received institution admission service fee for approved request " + assessment.admissionRequestId,
            "admission-assessment-" + assessmentId, req.user.id, timestamp, timestamp);
        }
        database.prepare("INSERT INTO secureid_entitlements_audit(id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)")
          .run(id(), req.user.id, "admission_fee_assessment_" + status, "admission_fee_assessment", assessmentId,
            JSON.stringify({ admissionRequestId: assessment.admissionRequestId, institutionId: assessment.institutionId, amountPaise, termsReference: assessment.termsReference, ledgerEntryId }), timestamp);
        database.exec("COMMIT");
      } catch (error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
      }
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, assessmentId, status, amountPaise, currency: "INR", ledgerEntryId, collectionEnabled: false, paymentGatewayUsed: false });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/monetization/admission-fee-assessments", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const assessments = database.prepare(`
        SELECT a.id,a.admission_request_id AS admissionRequestId,a.institution_id AS institutionId,
          i.name AS institutionName,a.student_user_id AS studentUserId,u.email AS studentEmail,
          a.bill_to AS billTo,a.amount_paise AS amountPaise,a.currency,a.status,
          a.terms_reference AS termsReference,a.created_at AS createdAt,a.updated_at AS updatedAt
        FROM secureid_admission_fee_assessments a
        JOIN institutions i ON i.id=a.institution_id
        LEFT JOIN users u ON u.id=a.student_user_id
        ORDER BY a.created_at DESC LIMIT 500
      `).all().map(row => ({ ...row, amountPaise: row.amountPaise === null ? null : Number(row.amountPaise) }));
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, assessments, billingEnabled: false, collectionEnabled: false });
    } catch (error) { next(error); }
  });
}
