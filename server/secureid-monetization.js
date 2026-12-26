import crypto from "node:crypto";

const id = () => crypto.randomUUID();
const now = () => new Date().toISOString();
const categories = new Set(["institution_subscription", "admission_service_fee", "premium_storage", "sponsorship", "other"]);
const statuses = new Set(["pending", "paid", "void"]);
const clean = (value, max = 180) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message) => res.status(status).json({ success: false, message });

export function registerSecureIdMonetization({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin }) {
  database.exec(`
    CREATE TABLE IF NOT EXISTS secureid_financial_entries (
      id TEXT PRIMARY KEY,
      category TEXT NOT NULL CHECK(category IN ('institution_subscription','admission_service_fee','premium_storage','sponsorship','other')),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','void')),
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK(currency='INR'),
      institution_id TEXT REFERENCES institutions(id) ON DELETE SET NULL,
      student_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      reference TEXT,
      description TEXT NOT NULL,
      idempotency_key TEXT NOT NULL UNIQUE,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      paid_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_secureid_financial_entries_created ON secureid_financial_entries(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_secureid_financial_entries_status ON secureid_financial_entries(status,category);
    CREATE TABLE IF NOT EXISTS secureid_sponsorships (
      id TEXT PRIMARY KEY,
      sponsor_name TEXT NOT NULL,
      campaign_name TEXT NOT NULL,
      placement_label TEXT NOT NULL DEFAULT 'Sponsored',
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','active','paused','ended')),
      starts_at TEXT,
      ends_at TEXT,
      notes TEXT,
      created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_secureid_sponsorships_status ON secureid_sponsorships(status,created_at DESC);
    CREATE TABLE IF NOT EXISTS secureid_monetization_audit (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );
  `);

  for (const [column, definition] of [
    ["placement_key", "TEXT NOT NULL DEFAULT 'public_home'"],
    ["creative_text", "TEXT NOT NULL DEFAULT ''"],
    ["destination_url", "TEXT NOT NULL DEFAULT ''"]
  ]) {
    try { database.exec("ALTER TABLE secureid_sponsorships ADD COLUMN " + column + " " + definition); }
    catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  }
  const sponsorshipPlacements = new Set(["public_home", "scholarships_info", "institution_directory"]);
  const safeHttpsUrl = value => {
    try { const parsed = new URL(value); return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : null; }
    catch { return null; }
  };

  function ownerOnly(req, res, next) {
    if (req.user?.role !== "owner") return fail(res, 403, "SecureID Owner access is required.");
    return requireMfaProduction(req, res, next);
  }
  // Proposed institution plans are catalogue records only. They cannot activate
  // billing, change subscriptions, or enable paid services.
  database.exec(`
    CREATE TABLE IF NOT EXISTS secureid_plan_catalog (
      plan_key TEXT PRIMARY KEY,
      display_name TEXT NOT NULL,
      billing_period TEXT NOT NULL CHECK(billing_period IN ('free','monthly','quote')),
      price_paise INTEGER CHECK(price_paise IS NULL OR price_paise >= 0),
      quote_only INTEGER NOT NULL DEFAULT 0 CHECK(quote_only IN (0,1)),
      status TEXT NOT NULL DEFAULT 'draft' CHECK(status='draft'),
      description TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
  try {
    database.exec("ALTER TABLE secureid_plan_catalog ADD COLUMN storage_quota_bytes INTEGER CHECK(storage_quota_bytes IS NULL OR storage_quota_bytes > 0)");
  } catch (error) {
    if (!String(error?.message || "").includes("duplicate column name")) throw error;
  }
  const planSeedTime = now();
  const insertPlan = database.prepare(`
    INSERT OR IGNORE INTO secureid_plan_catalog
      (plan_key,display_name,billing_period,price_paise,quote_only,status,description,created_at,updated_at)
    VALUES(?,?,?,?,?,'draft',?,?,?)
  `);
  [
    ["free_pilot","Free Pilot","free",0,0,"Free pilot proposal for approved institutions."],
    ["starter","Starter","monthly",299900,0,"Proposed monthly institution subscription."],
    ["growth","Growth","monthly",599900,0,"Proposed monthly institution subscription."],
    ["enterprise","Enterprise","quote",null,1,"Custom institution proposal; contact required."]
  ].forEach(([key,name,period,price,quote,description]) =>
    insertPlan.run(key,name,period,price,quote,description,planSeedTime,planSeedTime)
  );


  function audit(actor, action, type, entityId, details = {}) {
    database.prepare("INSERT INTO secureid_monetization_audit(id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(id(), actor, action, type, entityId || null, JSON.stringify(details), now());
  }

  app.get("/api/admin/monetization/overview", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const totals = database.prepare(`
        SELECT
          COALESCE(SUM(CASE WHEN status='paid' THEN amount_paise ELSE 0 END),0) AS paidPaise,
          COALESCE(SUM(CASE WHEN status='pending' THEN amount_paise ELSE 0 END),0) AS pendingPaise,
          COUNT(*) AS entryCount,
          SUM(CASE WHEN status='paid' THEN 1 ELSE 0 END) AS paidCount
        FROM secureid_financial_entries
      `).get();
      const byCategory = database.prepare(`
        SELECT category,
          COALESCE(SUM(CASE WHEN status='paid' THEN amount_paise ELSE 0 END),0) AS paidPaise,
          COALESCE(SUM(CASE WHEN status='pending' THEN amount_paise ELSE 0 END),0) AS pendingPaise,
          COUNT(*) AS count
        FROM secureid_financial_entries GROUP BY category ORDER BY category
      `).all();
      const storage = database.prepare("SELECT COUNT(*) AS documents,COALESCE(SUM(size_bytes),0) AS bytes FROM secure_documents WHERE deleted_at IS NULL").get();
      const sponsorships = database.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active FROM secureid_sponsorships").get();
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({
        success: true,
        billingMode: "manual_ledger_only",
        livePaymentsEnabled: false,
        totals: {
          paidPaise: Number(totals.paidPaise || 0),
          pendingPaise: Number(totals.pendingPaise || 0),
          entryCount: Number(totals.entryCount || 0),
          paidCount: Number(totals.paidCount || 0)
        },
        byCategory: byCategory.map(row => ({ ...row, paidPaise: Number(row.paidPaise), pendingPaise: Number(row.pendingPaise), count: Number(row.count) })),
        storage: { documents: Number(storage.documents || 0), bytes: Number(storage.bytes || 0) },
        sponsorships: { total: Number(sponsorships.total || 0), active: Number(sponsorships.active || 0) }
      });
    } catch (error) { next(error); }
  });


  app.get("/api/admin/monetization/plans", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const plans = database.prepare(`
        SELECT plan_key AS planKey,display_name AS displayName,billing_period AS billingPeriod,
          price_paise AS pricePaise,quote_only AS quoteOnly,storage_quota_bytes AS storageQuotaBytes,status,description
        FROM secureid_plan_catalog
        ORDER BY CASE plan_key WHEN 'free_pilot' THEN 0 WHEN 'starter' THEN 1 WHEN 'growth' THEN 2 WHEN 'enterprise' THEN 3 ELSE 4 END,display_name
      `).all().map(plan => ({ ...plan, pricePaise: plan.pricePaise === null ? null : Number(plan.pricePaise), quoteOnly: Boolean(plan.quoteOnly) }));
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, plans, billingEnabled: false, message: "All catalogue prices are draft proposals and are not available for purchase." });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/monetization/subscriptions", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const subscriptions = database.prepare(`
        SELECT i.id AS institutionId,i.name AS institutionName,
          COALESCE(s.plan_key,'free_pilot') AS planKey,
          COALESCE(s.status,'pilot') AS status,
          s.starts_at AS startsAt,s.ends_at AS endsAt,
          COALESCE(s.features_json,'[]') AS featuresJson
        FROM institutions i
        LEFT JOIN institution_subscriptions s ON s.institution_id=i.id
        ORDER BY lower(i.name),i.id
      `).all().map(item => {
        let features = [];
        try { const parsed = JSON.parse(item.featuresJson || "[]"); if (Array.isArray(parsed)) features = parsed.filter(value => typeof value === "string"); } catch {}
        return { institutionId: item.institutionId, institutionName: item.institutionName, planKey: item.planKey, status: item.status, startsAt: item.startsAt, endsAt: item.endsAt, features };
      });
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, subscriptions, billingEnabled: false });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/monetization/entries", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const rows = database.prepare(`
        SELECT e.id,e.category,e.status,e.amount_paise AS amountPaise,e.currency,
          e.institution_id AS institutionId,i.name AS institutionName,
          e.student_user_id AS studentUserId,u.email AS studentEmail,
          e.reference,e.description,e.created_at AS createdAt,e.paid_at AS paidAt
        FROM secureid_financial_entries e
        LEFT JOIN institutions i ON i.id=e.institution_id
        LEFT JOIN users u ON u.id=e.student_user_id
        ORDER BY e.created_at DESC LIMIT 250
      `).all();
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, entries: rows });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/monetization/entries", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const category = clean(req.body?.category, 40);
      const status = clean(req.body?.status || "pending", 20);
      const amountPaise = Number(req.body?.amountPaise);
      const institutionId = clean(req.body?.institutionId, 128) || null;
      const studentUserId = clean(req.body?.studentUserId, 128) || null;
      const reference = clean(req.body?.reference, 120) || null;
      const description = clean(req.body?.description, 240);
      const idempotencyKey = clean(req.body?.idempotencyKey, 120);
      if (!categories.has(category) || !statuses.has(status) || !Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > 100000000000 || !description || !/^[A-Za-z0-9_-]{12,120}$/.test(idempotencyKey)) {
        return fail(res, 400, "Enter a valid category, status, amount in paise, description and unique idempotency key.");
      }
      if (institutionId && !database.prepare("SELECT 1 FROM institutions WHERE id=?").get(institutionId)) return fail(res, 404, "Institution was not found.");
      if (studentUserId && !database.prepare("SELECT 1 FROM users WHERE id=?").get(studentUserId)) return fail(res, 404, "Student account was not found.");
      const entryId = id(), timestamp = now();
      database.prepare(`
        INSERT INTO secureid_financial_entries
          (id,category,status,amount_paise,currency,institution_id,student_user_id,reference,description,idempotency_key,created_by,created_at,paid_at)
        VALUES(?,?,?,?, 'INR',?,?,?,?,?,?,?,?)
      `).run(entryId, category, status, amountPaise, institutionId, studentUserId, reference, description, idempotencyKey, req.user.id, timestamp, status === "paid" ? timestamp : null);
      audit(req.user.id, "financial_entry_created", "financial_entry", entryId, { category, status, amountPaise, institutionId });
      res.setHeader("Cache-Control", "no-store");
      return res.status(201).json({ success: true, entry: { id: entryId, category, status, amountPaise, currency: "INR", institutionId, studentUserId, reference, description, createdAt: timestamp, paidAt: status === "paid" ? timestamp : null } });
    } catch (error) {
      if (String(error?.message || "").includes("UNIQUE constraint failed")) return fail(res, 409, "This ledger entry has already been recorded (duplicate idempotency key).");
      next(error);
    }
  });

  app.patch("/api/admin/monetization/entries/:entryId", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const entryId = clean(req.params.entryId, 128);
      const status = clean(req.body?.status, 20);
      if (!["paid", "void"].includes(status)) return fail(res, 400, "A pending entry can only be marked paid or void.");
      const row = database.prepare("SELECT id,status,category,amount_paise FROM secureid_financial_entries WHERE id=?").get(entryId);
      if (!row) return fail(res, 404, "Ledger entry was not found.");
      if (row.status !== "pending") return fail(res, 409, "Only pending ledger entries can be updated.");
      const timestamp = now();
      const changed = database.prepare("UPDATE secureid_financial_entries SET status=?,paid_at=? WHERE id=? AND status='pending'")
        .run(status, status === "paid" ? timestamp : null, entryId);
      if (changed.changes !== 1) return fail(res, 409, "Ledger entry was updated by another request.");
      audit(req.user.id, "financial_entry_" + status, "financial_entry", entryId, { category: row.category, amountPaise: Number(row.amount_paise) });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ success: true, status });
    } catch (error) { next(error); }
  });

  app.get("/api/sponsorships/placements/:placementKey", (req, res, next) => {
    try {
      const placementKey = clean(req.params.placementKey, 40);
      if (!sponsorshipPlacements.has(placementKey)) return fail(res, 404, "Sponsored placement was not found.");
      const timestamp = now();
      const campaigns = database.prepare(`
        SELECT id,sponsor_name AS sponsorName,campaign_name AS campaignName,
          placement_label AS placementLabel,creative_text AS creativeText,destination_url AS destinationUrl
        FROM secureid_sponsorships
        WHERE status='active' AND placement_key=?
          AND (starts_at IS NULL OR starts_at='' OR starts_at<=?)
          AND (ends_at IS NULL OR ends_at='' OR ends_at>?)
          AND destination_url LIKE 'https://%'
        ORDER BY created_at DESC LIMIT 3
      `).all(placementKey, timestamp, timestamp);
      res.setHeader("Cache-Control", "public, max-age=60, stale-while-revalidate=120");
      res.setHeader("X-Content-Type-Options", "nosniff");
      return res.json({ success: true, placementKey, campaigns: campaigns.map(item => ({
        id: item.id, sponsorName: item.sponsorName, label: item.placementLabel,
        campaignName: item.campaignName, text: item.creativeText, destinationUrl: item.destinationUrl
      })) });
    } catch (error) { next(error); }
  });

  app.get("/api/admin/monetization/sponsorships", requireAuth, ownerOnly, (req, res, next) => {
    try {
      const sponsorships = database.prepare(`
        SELECT id,sponsor_name AS sponsorName,campaign_name AS campaignName,
          placement_label AS placementLabel,placement_key AS placementKey,
          creative_text AS creativeText,destination_url AS destinationUrl,
          status,starts_at AS startsAt,ends_at AS endsAt,
          notes,created_at AS createdAt,updated_at AS updatedAt
        FROM secureid_sponsorships ORDER BY created_at DESC LIMIT 200
      `).all();
      res.setHeader("Cache-Control", "private, no-store");
      return res.json({ success: true, sponsorships });
    } catch (error) { next(error); }
  });

  app.post("/api/admin/monetization/sponsorships", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const sponsorName = clean(req.body?.sponsorName, 120);
      const campaignName = clean(req.body?.campaignName, 120);
      const placementLabel = clean(req.body?.placementLabel || "Sponsored", 40);
      const placementKey = clean(req.body?.placementKey || "public_home", 40);
      const creativeText = clean(req.body?.creativeText, 280);
      const destinationUrl = safeHttpsUrl(clean(req.body?.destinationUrl, 1000));
      const startsAt = req.body?.startsAt ? clean(req.body.startsAt, 40) : null;
      const endsAt = req.body?.endsAt ? clean(req.body.endsAt, 40) : null;
      const notes = clean(req.body?.notes, 500) || null;
      const status = clean(req.body?.status || "draft", 20);
      if (!sponsorName || !campaignName || placementLabel !== "Sponsored" || !sponsorshipPlacements.has(placementKey) || !creativeText || !destinationUrl || !["draft", "active", "paused", "ended"].includes(status)) return fail(res, 400, "Enter a sponsor, campaign, approved placement, sponsored copy, secure HTTPS destination and valid status.");
      if (startsAt && !Number.isFinite(Date.parse(startsAt)) || endsAt && !Number.isFinite(Date.parse(endsAt)) || startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) return fail(res, 400, "Enter a valid sponsorship date range.");
      const sponsorshipId = id(), timestamp = now();
      database.prepare("INSERT INTO secureid_sponsorships(id,sponsor_name,campaign_name,placement_label,status,starts_at,ends_at,notes,created_by,created_at,updated_at,placement_key,creative_text,destination_url) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)")
        .run(sponsorshipId, sponsorName, campaignName, placementLabel, status, startsAt, endsAt, notes, req.user.id, timestamp, timestamp, placementKey, creativeText, destinationUrl);
      audit(req.user.id, "sponsorship_created", "sponsorship", sponsorshipId, { sponsorName, campaignName, status, placementKey });
      res.setHeader("Cache-Control", "no-store");
      return res.status(201).json({ success: true, sponsorship: { id: sponsorshipId, sponsorName, campaignName, placementLabel, placementKey, creativeText, destinationUrl, status, startsAt, endsAt, notes, createdAt: timestamp, updatedAt: timestamp } });
    } catch (error) { next(error); }
  });

  app.patch("/api/admin/monetization/sponsorships/:sponsorshipId", enforceSameOrigin, requireAuth, ownerOnly, (req, res, next) => {
    try {
      const sponsorshipId = clean(req.params.sponsorshipId, 128);
      const status = clean(req.body?.status, 20);
      if (!["draft", "active", "paused", "ended"].includes(status)) return fail(res, 400, "Choose a valid sponsorship status.");
      const row = database.prepare("SELECT id,status,placement_key AS placementKey,creative_text AS creativeText,destination_url AS destinationUrl,starts_at AS startsAt,ends_at AS endsAt FROM secureid_sponsorships WHERE id=?").get(sponsorshipId);
      if (!row) return fail(res, 404, "Sponsorship was not found.");
      if (status === "active") {
        if (!sponsorshipPlacements.has(row.placementKey) || !row.creativeText || !safeHttpsUrl(row.destinationUrl)) return fail(res, 409, "Campaign needs an approved placement, sponsored copy and HTTPS destination before activation.");
        const current = Date.parse(now());
        if (row.startsAt && Date.parse(row.startsAt) > current || row.endsAt && Date.parse(row.endsAt) <= current) return fail(res, 409, "Campaign is outside its scheduled delivery window.");
      }
      database.prepare("UPDATE secureid_sponsorships SET status=?,updated_at=? WHERE id=?").run(status, now(), sponsorshipId);
      audit(req.user.id, "sponsorship_" + status, "sponsorship", sponsorshipId, { fromStatus: row.status, toStatus: status, placementKey: row.placementKey });
      res.setHeader("Cache-Control", "no-store");
      return res.json({ success: true, status });
    } catch (error) { next(error); }
  });


  // Admission service fees are assessed only after an
  // application. The institution is the payer; no student-facing charge exists.
  database.exec(`
    CREATE TABLE IF NOT EXISTS secureid_institution_admission_fee_terms (
      institution_id TEXT PRIMARY KEY REFERENCES institutions(id) ON DELETE CASCADE,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      terms_reference TEXT NOT NULL,
      agreed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
      agreed_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS secureid_admission_fee_assessments (
      id TEXT PRIMARY KEY,
      request_id TEXT NOT NULL UNIQUE REFERENCES institution_admission_requests(id) ON DELETE CASCADE,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      amount_paise INTEGER CHECK(amount_paise IS NULL OR amount_paise > 0),
      status TEXT NOT NULL CHECK(status IN ('awaiting_terms','pending','paid','void')),
      terms_reference TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      paid_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_secureid_admission_fee_assessments_institution ON secureid_admission_fee_assessments(institution_id,status,created_at DESC);
  `);

  function materializeApprovedAdmissionAssessments() {
    const timestamp = now();
    database.prepare(`
      INSERT OR IGNORE INTO secureid_admission_fee_assessments
        (id,request_id,institution_id,student_user_id,amount_paise,status,terms_reference,created_at,updated_at)
      SELECT lower(hex(randomblob(4))) || '-' || lower(hex(randomblob(2))) || '-4' ||
        substr(lower(hex(randomblob(2))),2) || '-' ||
        substr('89ab',abs(random()) % 4 + 1,1) || substr(lower(hex(randomblob(2))),2) || '-' ||
        lower(hex(randomblob(6))),
        r.id,r.institution_id,r.student_user_id,t.amount_paise,
        CASE WHEN t.institution_id IS NULL THEN 'awaiting_terms' ELSE 'pending' END,
        t.terms_reference,?,?
      FROM institution_admission_requests r
      LEFT JOIN secureid_institution_admission_fee_terms t ON t.institution_id=r.institution_id
      WHERE r.status='approved'
      ON CONFLICT(request_id) DO UPDATE SET
        amount_paise=excluded.amount_paise,
        status='pending',
        terms_reference=excluded.terms_reference,
        updated_at=excluded.updated_at
      WHERE secureid_admission_fee_assessments.status='awaiting_terms'
        AND excluded.status='pending'
    `).run(timestamp,timestamp);
  }

  app.get("/api/admin/monetization/admission-fee-assessments", requireAuth, ownerOnly, (req,res,next) => {
    try {
      materializeApprovedAdmissionAssessments();
      const assessments = database.prepare(`
        SELECT a.id,a.request_id AS requestId,a.institution_id AS institutionId,
          i.name AS institutionName,a.student_user_id AS studentUserId,u.email AS studentEmail,
          a.amount_paise AS amountPaise,a.status,a.terms_reference AS termsReference,
          a.created_at AS createdAt,a.updated_at AS updatedAt,a.paid_at AS paidAt
        FROM secureid_admission_fee_assessments a
        JOIN institutions i ON i.id=a.institution_id
        LEFT JOIN users u ON u.id=a.student_user_id
        ORDER BY a.created_at DESC LIMIT 500
      `).all().map(item => ({...item,amountPaise:item.amountPaise===null?null:Number(item.amountPaise)}));
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,assessments,payer:"institution",studentChargesEnabled:false});
    } catch(error) { next(error); }
  });

  app.put("/api/admin/monetization/institutions/:institutionId/admission-fee-terms", enforceSameOrigin, requireAuth, ownerOnly, (req,res,next) => {
    try {
      const institutionId=clean(req.params.institutionId,128);
      const amountPaise=Number(req.body?.amountPaise);
      const termsReference=clean(req.body?.termsReference,160);
      if(req.body?.agreed!==true || !Number.isSafeInteger(amountPaise) || amountPaise<=0 || amountPaise>100000000000 || !termsReference) {
        return fail(res,400,"Confirm the institution agreement and provide a valid fee in paise and agreement reference.");
      }
      if(!database.prepare("SELECT 1 FROM institutions WHERE id=?").get(institutionId)) return fail(res,404,"Institution was not found.");
      const timestamp=now();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare(`
          INSERT INTO secureid_institution_admission_fee_terms(institution_id,amount_paise,terms_reference,agreed_by,agreed_at,updated_at)
          VALUES(?,?,?,?,?,?)
          ON CONFLICT(institution_id) DO UPDATE SET amount_paise=excluded.amount_paise,
            terms_reference=excluded.terms_reference,agreed_by=excluded.agreed_by,
            agreed_at=excluded.agreed_at,updated_at=excluded.updated_at
        `).run(institutionId,amountPaise,termsReference,req.user.id,timestamp,timestamp);
        const changed=database.prepare(`
          UPDATE secureid_admission_fee_assessments
          SET amount_paise=?,status='pending',terms_reference=?,updated_at=?
          WHERE institution_id=? AND status='awaiting_terms'
        `).run(amountPaise,termsReference,timestamp,institutionId);
        audit(req.user.id,"admission_fee_terms_saved","institution",institutionId,{amountPaise,termsReference,assessmentsUpdated:Number(changed.changes||0)});
        database.exec("COMMIT");
        res.setHeader("Cache-Control","no-store");
        return res.json({success:true,amountPaise,termsReference,assessmentsUpdated:Number(changed.changes||0),payer:"institution",studentChargesEnabled:false});
      } catch(error) { try{database.exec("ROLLBACK");}catch{} throw error; }
    } catch(error) { next(error); }
  });

  app.patch("/api/admin/monetization/admission-fee-assessments/:assessmentId", enforceSameOrigin, requireAuth, ownerOnly, (req,res,next) => {
    try {
      const assessmentId=clean(req.params.assessmentId,128);
      const status=clean(req.body?.status,20);
      if(!["paid","void"].includes(status)) return fail(res,400,"Choose paid or void for a pending institution assessment.");
      const timestamp=now();
      database.exec("BEGIN IMMEDIATE");
      try {
        const row=database.prepare(`
          SELECT id,institution_id AS institutionId,student_user_id AS studentUserId,
            amount_paise AS amountPaise,terms_reference AS termsReference,status
          FROM secureid_admission_fee_assessments WHERE id=?
        `).get(assessmentId);
        if(!row) { database.exec("ROLLBACK"); return fail(res,404,"Admission fee assessment was not found."); }
        if(row.status!=="pending" || !Number.isSafeInteger(Number(row.amountPaise)) || Number(row.amountPaise)<=0) {
          database.exec("ROLLBACK"); return fail(res,409,"Only an agreed pending assessment can be marked paid or void.");
        }
        const changed=database.prepare("UPDATE secureid_admission_fee_assessments SET status=?,paid_at=?,updated_at=? WHERE id=? AND status='pending'")
          .run(status,status==="paid"?timestamp:null,timestamp,assessmentId);
        if(changed.changes!==1) throw new Error("Admission fee assessment changed concurrently.");
        if(status==="paid") {
          const ledgerKey="admission-assessment-"+assessmentId;
          database.prepare(`
            INSERT OR IGNORE INTO secureid_financial_entries
              (id,category,status,amount_paise,currency,institution_id,student_user_id,reference,description,idempotency_key,created_by,created_at,paid_at)
            VALUES(?,'admission_service_fee','paid',?,'INR',?,?,?,?,?,?,?,?)
          `).run(id(),Number(row.amountPaise),row.institutionId,row.studentUserId,row.termsReference,"Institution admission service fee · assessment "+assessmentId,ledgerKey,req.user.id,timestamp,timestamp);
        }
        audit(req.user.id,"admission_fee_assessment_"+status,"admission_fee_assessment",assessmentId,{institutionId:row.institutionId,amountPaise:Number(row.amountPaise)});
        database.exec("COMMIT");
        res.setHeader("Cache-Control","no-store");
        return res.json({success:true,status,payer:"institution",studentChargesEnabled:false});
      } catch(error) { try{database.exec("ROLLBACK");}catch{} throw error; }
    } catch(error) { next(error); }
  });
}
