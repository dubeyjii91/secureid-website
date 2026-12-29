import { ensureInstitutionFeeWaiverSchema } from "./institution-fee-waiver-schema.js";
import { ensureInstitutionFeeInstallmentSchema, reconcileInstitutionFeeInstallments } from "./institution-fee-installments.js";
import crypto from "node:crypto";
import QRCode from "qrcode";

const id = () => crypto.randomUUID();
const iso = () => new Date().toISOString();
const safeText = (value, max = 160) => String(value ?? "").trim().slice(0, max);
const fail = (res, status, message, code) => res.status(status).json({ success: false, message, ...(code ? { code } : {}) });

export function registerInstitutionModules({
  app, database, requireAuth, requireMfaProduction, enforceSameOrigin,
  getInstitutionMembership, hasInstitutionFeature
}) {
  const tableExists = (name) => Boolean(database.prepare(
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?"
  ).get(name));
  const columnNames = (name) => database.prepare(`PRAGMA table_info(${name})`).all().map(column => column.name);
  const unusedTableName = (base) => {
    let name = base, suffix = 1;
    while (tableExists(name)) name = `${base}_${suffix++}`;
    return name;
  };

  // Earlier releases used institution_staff_attendance for QR check-ins and
  // renamed the original HR records to a *_legacy table. Restore HR's table
  // name, while moving QR rows into their dedicated table without discarding
  // either dataset.
  if (tableExists("institution_staff_attendance")) {
    const columns = columnNames("institution_staff_attendance");
    const qrSchema = ["session_id", "user_id", "challenge_id", "checked_in_at"]
      .every(name => columns.includes(name));
    if (qrSchema) {
      if (!tableExists("institution_staff_qr_attendance")) {
        database.exec("ALTER TABLE institution_staff_attendance RENAME TO institution_staff_qr_attendance");
      } else {
        database.exec(`
          INSERT OR IGNORE INTO institution_staff_qr_attendance
            (id,institution_id,session_id,user_id,challenge_id,checked_in_at)
          SELECT id,institution_id,session_id,user_id,challenge_id,checked_in_at
          FROM institution_staff_attendance
        `);
        database.exec(`ALTER TABLE institution_staff_attendance RENAME TO ${unusedTableName("institution_staff_attendance_qr_legacy")}`);
      }
    } else if (!columns.includes("staff_id")) {
      database.exec(`ALTER TABLE institution_staff_attendance RENAME TO ${unusedTableName("institution_staff_attendance_legacy")}`);
    }
  }
  if (!tableExists("institution_staff_attendance") && tableExists("institution_staff_attendance_legacy")) {
    const legacyColumns = columnNames("institution_staff_attendance_legacy");
    if (legacyColumns.includes("staff_id") && legacyColumns.includes("attendance_date")) {
      database.exec("ALTER TABLE institution_staff_attendance_legacy RENAME TO institution_staff_attendance");
    }
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS institution_student_profiles (
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      student_number TEXT, department TEXT, program TEXT, academic_year TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','graduated','suspended','withdrawn')),
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      PRIMARY KEY(institution_id,user_id)
    );
    CREATE TABLE IF NOT EXISTS institution_staff (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      full_name TEXT NOT NULL, email TEXT, employee_code TEXT, department TEXT, designation TEXT,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_institution_staff_code
      ON institution_staff(institution_id,employee_code) WHERE employee_code IS NOT NULL AND employee_code <> '';
    CREATE TABLE IF NOT EXISTS institution_courses (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_code TEXT NOT NULL, title TEXT NOT NULL, department TEXT, academic_year TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(institution_id,course_code,academic_year)
    );
    CREATE TABLE IF NOT EXISTS institution_course_enrollments (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES institution_courses(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'enrolled' CHECK(status IN ('enrolled','completed','withdrawn')),
      enrolled_at TEXT NOT NULL, created_by TEXT NOT NULL REFERENCES users(id), updated_at TEXT NOT NULL,
      UNIQUE(course_id,student_user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_institution_enrollments_student
      ON institution_course_enrollments(institution_id,student_user_id,status);
    CREATE TRIGGER IF NOT EXISTS institution_enrollment_validate_membership
    BEFORE INSERT ON institution_course_enrollments
    WHEN NOT EXISTS (
      SELECT 1 FROM institution_courses c JOIN institution_memberships m
        ON m.institution_id=c.institution_id AND m.user_id=NEW.student_user_id
      LEFT JOIN institution_student_profiles p
        ON p.institution_id=c.institution_id AND p.user_id=NEW.student_user_id
      WHERE c.id=NEW.course_id AND c.institution_id=NEW.institution_id
        AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'
    )
    BEGIN SELECT RAISE(ABORT,'INVALID_INSTITUTION_STUDENT_ENROLLMENT'); END;

    CREATE TABLE IF NOT EXISTS institution_course_sections (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES institution_courses(id) ON DELETE CASCADE,
      section_code TEXT NOT NULL, section_name TEXT NOT NULL, capacity INTEGER,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','inactive')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(course_id,section_code)
    );
    CREATE INDEX IF NOT EXISTS idx_institution_sections_course
      ON institution_course_sections(institution_id,course_id,status);
    CREATE TABLE IF NOT EXISTS institution_timetable_entries (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES institution_courses(id) ON DELETE CASCADE,
      weekday INTEGER NOT NULL CHECK(weekday BETWEEN 1 AND 7),
      starts_at TEXT NOT NULL, ends_at TEXT NOT NULL, room TEXT,
      staff_id TEXT REFERENCES institution_staff(id) ON DELETE SET NULL,
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      CHECK(starts_at < ends_at)
    );
    CREATE INDEX IF NOT EXISTS idx_institution_timetable_day ON institution_timetable_entries(institution_id,weekday,starts_at);
    CREATE TRIGGER IF NOT EXISTS institution_timetable_prevent_overlap
    BEFORE INSERT ON institution_timetable_entries
    WHEN EXISTS (
      SELECT 1 FROM institution_timetable_entries t
      WHERE t.institution_id=NEW.institution_id AND t.weekday=NEW.weekday
        AND t.starts_at<NEW.ends_at AND t.ends_at>NEW.starts_at
        AND ((NEW.room IS NOT NULL AND NEW.room<>'' AND lower(COALESCE(t.room,''))=lower(NEW.room))
          OR (NEW.staff_id IS NOT NULL AND t.staff_id=NEW.staff_id))
    )
    BEGIN SELECT RAISE(ABORT,'TIMETABLE_RESOURCE_OVERLAP'); END;

    CREATE TRIGGER IF NOT EXISTS institution_timetable_prevent_student_overlap
    BEFORE INSERT ON institution_timetable_entries
    WHEN EXISTS (
      SELECT 1
      FROM institution_timetable_entries scheduled
      JOIN institution_course_enrollments existing
        ON existing.institution_id=scheduled.institution_id
       AND existing.course_id=scheduled.course_id
       AND existing.status='enrolled'
      JOIN institution_course_enrollments incoming
        ON incoming.institution_id=NEW.institution_id
       AND incoming.course_id=NEW.course_id
       AND incoming.student_user_id=existing.student_user_id
       AND incoming.status='enrolled'
      WHERE scheduled.institution_id=NEW.institution_id
        AND scheduled.weekday=NEW.weekday
        AND scheduled.starts_at<NEW.ends_at
        AND scheduled.ends_at>NEW.starts_at
    )
    BEGIN SELECT RAISE(ABORT,'STUDENT_TIMETABLE_OVERLAP'); END;

    CREATE TRIGGER IF NOT EXISTS institution_enrollment_prevent_timetable_overlap_insert
    BEFORE INSERT ON institution_course_enrollments
    WHEN NEW.status='enrolled' AND EXISTS (
      SELECT 1
      FROM institution_timetable_entries incoming
      JOIN institution_timetable_entries existing
        ON existing.institution_id=incoming.institution_id
       AND existing.weekday=incoming.weekday
       AND existing.starts_at<incoming.ends_at
       AND existing.ends_at>incoming.starts_at
       AND existing.course_id<>incoming.course_id
      JOIN institution_course_enrollments enrolled
        ON enrolled.institution_id=existing.institution_id
       AND enrolled.course_id=existing.course_id
       AND enrolled.student_user_id=NEW.student_user_id
       AND enrolled.status='enrolled'
      WHERE incoming.institution_id=NEW.institution_id
        AND incoming.course_id=NEW.course_id
    )
    BEGIN SELECT RAISE(ABORT,'STUDENT_TIMETABLE_OVERLAP'); END;

    CREATE TRIGGER IF NOT EXISTS institution_enrollment_prevent_timetable_overlap_update
    BEFORE UPDATE OF institution_id,course_id,student_user_id,status ON institution_course_enrollments
    WHEN NEW.status='enrolled' AND EXISTS (
      SELECT 1
      FROM institution_timetable_entries incoming
      JOIN institution_timetable_entries existing
        ON existing.institution_id=incoming.institution_id
       AND existing.weekday=incoming.weekday
       AND existing.starts_at<incoming.ends_at
       AND existing.ends_at>incoming.starts_at
       AND existing.course_id<>incoming.course_id
      JOIN institution_course_enrollments enrolled
        ON enrolled.institution_id=existing.institution_id
       AND enrolled.course_id=existing.course_id
       AND enrolled.student_user_id=NEW.student_user_id
       AND enrolled.status='enrolled'
       AND enrolled.id<>NEW.id
      WHERE incoming.institution_id=NEW.institution_id
        AND incoming.course_id=NEW.course_id
    )
    BEGIN SELECT RAISE(ABORT,'STUDENT_TIMETABLE_OVERLAP'); END;

    CREATE TABLE IF NOT EXISTS institution_attendance (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES institution_courses(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id), attendance_date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present','absent','late','excused')),
      marked_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(course_id,student_user_id,attendance_date)
    );
    CREATE TABLE IF NOT EXISTS institution_fee_invoices (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id), fee_head TEXT NOT NULL, description TEXT,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0), due_date TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','partial','paid','cancelled')),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS institution_fee_payments (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES institution_fee_invoices(id),
      student_user_id TEXT NOT NULL REFERENCES users(id), amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      method TEXT NOT NULL CHECK(method IN ('cash','upi','bank_transfer','card','other')),
      reference TEXT, idempotency_key TEXT NOT NULL, received_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL, UNIQUE(institution_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_inst_invoice_student ON institution_fee_invoices(institution_id,student_user_id,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_inst_attendance_course_date ON institution_attendance(institution_id,course_id,attendance_date);
    CREATE TABLE IF NOT EXISTS institution_attendance_sessions (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      closed_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_inst_attendance_sessions_institution
      ON institution_attendance_sessions(institution_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_attendance_qr_challenges (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES institution_attendance_sessions(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_inst_attendance_qr_session
      ON institution_attendance_qr_challenges(session_id,expires_at);
    CREATE TABLE IF NOT EXISTS institution_staff_qr_attendance (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      session_id TEXT NOT NULL REFERENCES institution_attendance_sessions(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id),
      challenge_id TEXT NOT NULL REFERENCES institution_attendance_qr_challenges(id),
      checked_in_at TEXT NOT NULL,
      UNIQUE(session_id,user_id)
    );
    CREATE INDEX IF NOT EXISTS idx_inst_staff_qr_attendance_user
      ON institution_staff_qr_attendance(institution_id,user_id,checked_in_at DESC);
    CREATE TABLE IF NOT EXISTS institution_assessments (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      course_id TEXT NOT NULL REFERENCES institution_courses(id) ON DELETE CASCADE,
      title TEXT NOT NULL, exam_date TEXT NOT NULL, total_marks_hundredths INTEGER NOT NULL CHECK(total_marks_hundredths > 0),
      created_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS institution_assessment_results (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      assessment_id TEXT NOT NULL REFERENCES institution_assessments(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id), marks_hundredths INTEGER NOT NULL CHECK(marks_hundredths >= 0),
      recorded_by TEXT NOT NULL REFERENCES users(id), created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      UNIQUE(assessment_id,student_user_id)
    );
    CREATE TABLE IF NOT EXISTS institution_operations_audit (
      id TEXT PRIMARY KEY, institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      actor_user_id TEXT NOT NULL REFERENCES users(id), action TEXT NOT NULL, entity_type TEXT NOT NULL,
      entity_id TEXT, details_json TEXT, created_at TEXT NOT NULL
    );
  `);

  const enrollmentColumns = database.prepare("PRAGMA table_info(institution_course_enrollments)").all();
  if (!enrollmentColumns.some(column => column.name === "section_id")) {
    database.exec("ALTER TABLE institution_course_enrollments ADD COLUMN section_id TEXT REFERENCES institution_course_sections(id) ON DELETE SET NULL");
  }
  database.exec(`
    CREATE TRIGGER IF NOT EXISTS institution_enrollment_section_validate_insert
    BEFORE INSERT ON institution_course_enrollments
    WHEN NEW.section_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM institution_course_sections s
      WHERE s.id=NEW.section_id AND s.institution_id=NEW.institution_id
        AND s.course_id=NEW.course_id AND s.status='active'
        AND (s.capacity IS NULL OR (SELECT COUNT(*) FROM institution_course_enrollments e
          WHERE e.section_id=s.id AND e.status='enrolled') < s.capacity)
    )
    BEGIN SELECT RAISE(ABORT,'INVALID_OR_FULL_INSTITUTION_SECTION'); END;
    CREATE TRIGGER IF NOT EXISTS institution_enrollment_section_validate_update
    BEFORE UPDATE OF section_id,status,course_id,institution_id ON institution_course_enrollments
    WHEN NEW.section_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM institution_course_sections s
      WHERE s.id=NEW.section_id AND s.institution_id=NEW.institution_id
        AND s.course_id=NEW.course_id AND s.status='active'
        AND (s.capacity IS NULL OR (SELECT COUNT(*) FROM institution_course_enrollments e
          WHERE e.section_id=s.id AND e.status='enrolled' AND e.id<>NEW.id) < s.capacity)
    )
    BEGIN SELECT RAISE(ABORT,'INVALID_OR_FULL_INSTITUTION_SECTION'); END;
  `);

  // New pilot modules are included for existing pilot institutions; this does not change paid plans or billing.
  const pilots = database.prepare("SELECT institution_id,features_json FROM institution_subscriptions WHERE status='pilot'").all();
  const added = ["student_management","staff_management","finance","academics","library"];
  for (const row of pilots) {
    let features = [];
    try { features = JSON.parse(row.features_json || "[]"); } catch {}
    if (!Array.isArray(features)) features = [];
    const next = [...new Set([...features, ...added])];
    if (next.length !== features.length) database.prepare("UPDATE institution_subscriptions SET features_json=?,updated_at=? WHERE institution_id=? AND status='pilot'")
      .run(JSON.stringify(next), iso(), row.institution_id);
  }

  function access(req, res, institutionId, feature, roles = ["institution_admin"]) {
    if (!institutionId || institutionId.length > 128) { fail(res, 400, "A valid institution is required."); return null; }
    if (!hasInstitutionFeature(institutionId, feature)) { fail(res, 403, "This module is not enabled for the institution.", "FEATURE_NOT_ENTITLED"); return null; }
    const member = getInstitutionMembership(req.user.id, institutionId);
    if (!member || member.status !== "active" || !roles.includes(member.role)) { fail(res, 403, "Your institution role does not allow this action."); return null; }
    return member;
  }
  function audit(institutionId, actor, action, type, entityId, details = {}) {
    database.prepare("INSERT INTO institution_operations_audit(id,institution_id,actor_user_id,action,entity_type,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(id(), institutionId, actor, action, type, entityId || null, JSON.stringify(details), iso());
  }

  app.get("/api/institutions/:institutionId/operations/overview", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128);
      const member = getInstitutionMembership(req.user.id,institutionId);
      if (!member || member.status !== "active" || member.role !== "institution_admin") return fail(res,403,"Institution administrator access is required.");
      const students = Number(database.prepare("SELECT COUNT(*) AS n FROM institution_memberships WHERE institution_id=? AND role='student' AND status='active'").get(institutionId).n);
      const staff = Number(database.prepare("SELECT COUNT(*) AS n FROM institution_staff WHERE institution_id=? AND status='active'").get(institutionId).n);
      const courses = Number(database.prepare("SELECT COUNT(*) AS n FROM institution_courses WHERE institution_id=?").get(institutionId).n);
      const invoices = database.prepare("SELECT COUNT(*) AS n,COALESCE(SUM(CASE WHEN status<>'paid' AND status<>'cancelled' THEN amount_paise ELSE 0 END),0) AS billed FROM institution_fee_invoices WHERE institution_id=?").get(institutionId);
      const payments = database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS total FROM institution_fee_payments WHERE institution_id=?").get(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,overview:{students,staff,courses,invoices:Number(invoices.n),billedPaise:Number(invoices.billed),collectedPaise:Number(payments.total)}});
    } catch (error) { next(error); }
  });

  app.get("/api/institutions/:institutionId/students", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);
      const member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only"].includes(member.role)) return fail(res,403,"Student directory access is not allowed for this role.");
      if(!hasInstitutionFeature(institutionId,"student_management")) return fail(res,403,"Student management is not enabled.","FEATURE_NOT_ENTITLED");
      const requestedPage=Number.parseInt(req.query.page,10),requestedSize=Number.parseInt(req.query.pageSize,10);
      const page=Math.min(100000,Math.max(1,Number.isFinite(requestedPage)?requestedPage:1));
      const pageSize=Math.min(100,Math.max(1,Number.isFinite(requestedSize)?requestedSize:50));
      const total=Number(database.prepare("SELECT COUNT(*) AS total FROM institution_memberships WHERE institution_id=? AND role='student' AND status IN ('active','suspended')").get(institutionId).total);
      const rows=database.prepare(`
        SELECT m.user_id AS userId,u.email,m.status AS membershipStatus,p.student_number AS studentNumber,p.department,p.program,
          p.academic_year AS academicYear,COALESCE(p.status,CASE WHEN m.status='suspended' THEN 'suspended' ELSE 'active' END) AS status,m.created_at AS joinedAt
        FROM institution_memberships m JOIN users u ON u.id=m.user_id
        LEFT JOIN institution_student_profiles p ON p.institution_id=m.institution_id AND p.user_id=m.user_id
        WHERE m.institution_id=? AND m.role='student' AND m.status IN ('active','suspended')
        ORDER BY u.email COLLATE NOCASE,m.user_id LIMIT ? OFFSET ?
      `).all(institutionId,pageSize,(page-1)*pageSize);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,students:rows,pagination:{page,pageSize,total,hasMore:page*pageSize<total},canManage:member.role==="institution_admin"});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/students/enroll", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);
      if(!access(req,res,institutionId,"student_management")) return;
      const rawEmails=Array.isArray(req.body?.emails)?req.body.emails:[];
      if(rawEmails.length<1||rawEmails.length>100) return fail(res,400,"Provide between 1 and 100 existing student account emails.");
      const emails=rawEmails.map(value=>safeText(value,254).toLowerCase());
      if(emails.some(email=>!/^\S+@\S+\.\S+$/.test(email))) return fail(res,400,"Every student email must be valid.");
      if(new Set(emails).size!==emails.length) return fail(res,400,"Remove duplicate email addresses before enrolling students.");
      const department=safeText(req.body?.department,100),program=safeText(req.body?.program,120),academicYear=safeText(req.body?.academicYear,20);
      const courseId=safeText(req.body?.courseId,128),sectionId=safeText(req.body?.sectionId,128);
      if(!program||!/^20\d{2}-20\d{2}$/.test(academicYear)) return fail(res,400,"Class / program and a valid academic year are required.");
      let course=null;
      if(courseId){
        course=database.prepare("SELECT id,academic_year AS academicYear FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
        if(!course||course.academicYear!==academicYear)return fail(res,400,"Choose a course from this institution for the selected academic year.");
        if(sectionId&&!database.prepare("SELECT id FROM institution_course_sections WHERE id=? AND institution_id=? AND course_id=? AND status='active'").get(sectionId,institutionId,courseId))return fail(res,400,"Choose an active section belonging to the selected course.");
      }else if(sectionId)return fail(res,400,"A course is required when selecting a section.");
      const users=emails.map(email=>database.prepare("SELECT id,email FROM users WHERE lower(email)=?").get(email));
      const missing=emails.filter((email,index)=>!users[index]);
      if(missing.length) return res.status(404).json({success:false,message:"Some email addresses do not have SecureID accounts yet. No students were enrolled.",unknownEmails:missing});
      const existing=users.filter(user=>database.prepare("SELECT 1 FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,user.id));
      if(existing.length) return res.status(409).json({success:false,message:"Some accounts already have a membership at this institution. No students were enrolled.",alreadyLinked:existing.map(user=>user.email)});
      const timestamp=iso(),enrolled=[];
      database.exec("BEGIN IMMEDIATE");
      try {
        for(const user of users){
          const membershipId=id();
          database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,'student','active',?,?)")
            .run(membershipId,institutionId,user.id,timestamp,timestamp);
          database.prepare("INSERT INTO institution_student_profiles(institution_id,user_id,student_number,department,program,academic_year,status,created_at,updated_at) VALUES(?,?,NULL,?,?,?,'active',?,?)")
            .run(institutionId,user.id,department||null,program,academicYear,timestamp,timestamp);
          let courseEnrollmentId=null;
          if(course){
            courseEnrollmentId=id();
            database.prepare("INSERT INTO institution_course_enrollments(id,institution_id,course_id,student_user_id,section_id,status,enrolled_at,created_by,updated_at) VALUES(?,?,?,?,?,'enrolled',?,?,?)")
              .run(courseEnrollmentId,institutionId,course.id,user.id,sectionId||null,timestamp,req.user.id,timestamp);
            audit(institutionId,req.user.id,"course_student_enrolled","course_enrollment",courseEnrollmentId,{courseId:course.id,studentUserId:user.id,sectionId:sectionId||null,source:"institution_admin_enrollment"});
          }
          audit(institutionId,req.user.id,"student_enrolled","student",user.id,{email:user.email,program,department,academicYear,source:"institution_admin_enrollment",courseId:course?.id||null});
          enrolled.push({userId:user.id,email:user.email,courseEnrollmentId});
        }
        database.exec("COMMIT");
      } catch(error) { try{database.exec("ROLLBACK");}catch{} throw error; }
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({success:true,enrolledCount:enrolled.length,courseEnrollmentCount:course?enrolled.length:0,students:enrolled});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/students/:userId/offboarding", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),userId=safeText(req.params.userId,128);
      if(!access(req,res,institutionId,"student_management")) return;
      const membership=database.prepare("SELECT id,status FROM institution_memberships WHERE institution_id=? AND user_id=? AND role='student' AND status IN ('active','suspended')").get(institutionId,userId);
      if(!membership) return fail(res,404,"Student membership was not found.");
      const profile=database.prepare("SELECT student_number AS studentNumber,department,program,academic_year AS academicYear,status FROM institution_student_profiles WHERE institution_id=? AND user_id=?").get(institutionId,userId);
      const enrollments=database.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN status='enrolled' THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN status='withdrawn' THEN 1 ELSE 0 END) AS withdrawn FROM institution_course_enrollments WHERE institution_id=? AND student_user_id=?").get(institutionId,userId);
      const attendance=Number(database.prepare("SELECT COUNT(*) AS n FROM institution_attendance WHERE institution_id=? AND student_user_id=?").get(institutionId,userId).n);
      const invoices=Number(database.prepare("SELECT COUNT(*) AS n FROM institution_fee_invoices WHERE institution_id=? AND student_user_id=?").get(institutionId,userId).n);
      const results=Number(database.prepare("SELECT COUNT(*) AS n FROM institution_assessment_results WHERE institution_id=? AND student_user_id=?").get(institutionId,userId).n);
      const reviewSubmissions=tableExists("institution_review_submissions")?Number(database.prepare("SELECT COUNT(*) AS n FROM institution_review_submissions WHERE institution_id=? AND student_user_id=?").get(institutionId,userId).n):0;
      const parentLinks=tableExists("institution_parent_links")?database.prepare("SELECT COUNT(*) AS total,SUM(CASE WHEN status='active' THEN 1 ELSE 0 END) AS active,SUM(CASE WHEN status='revoked' THEN 1 ELSE 0 END) AS revoked FROM institution_parent_links WHERE institution_id=? AND student_user_id=?").get(institutionId,userId):{total:0,active:0,revoked:0};
      const history=database.prepare("SELECT id,action,details_json AS details,created_at AS createdAt FROM institution_operations_audit WHERE institution_id=? AND entity_type='student' AND entity_id=? AND action='student_offboarded' ORDER BY created_at DESC LIMIT 50").all(institutionId,userId).map(row=>({...row,details:(()=>{try{return JSON.parse(row.details||"{}");}catch{return {};}})()}));
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,student:{studentNumber:profile?.studentNumber||"",department:profile?.department||"",program:profile?.program||"",academicYear:profile?.academicYear||"",status:profile?.status||"active"},membershipStatus:membership.status,retentionStatus:"retained",automaticDeletion:false,records:{courseEnrollments:Number(enrollments.total||0),activeCourseEnrollments:Number(enrollments.active||0),withdrawnCourseEnrollments:Number(enrollments.withdrawn||0),attendance,feeInvoices:invoices,assessmentResults:results,reviewSubmissions,parentLinks:Number(parentLinks.total||0),activeParentLinks:Number(parentLinks.active||0),revokedParentLinks:Number(parentLinks.revoked||0)},history});
    } catch(error){next(error);}
  });

  app.put("/api/institutions/:institutionId/students/:userId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128), userId=safeText(req.params.userId,128);
      if(!access(req,res,institutionId,"student_management")) return;
      const membership=database.prepare("SELECT id,status FROM institution_memberships WHERE institution_id=? AND user_id=? AND role='student' AND status IN ('active','suspended')").get(institutionId,userId);
      if(!membership) return fail(res,404,"Active student membership was not found.");
      const studentNumber=safeText(req.body?.studentNumber,60),department=safeText(req.body?.department,100),program=safeText(req.body?.program,120),academicYear=safeText(req.body?.academicYear,20),status=safeText(req.body?.status||"active",20),statusReason=safeText(req.body?.statusReason,500);
      if(!["active","graduated","suspended","withdrawn"].includes(status)||!/^$|^20\d{2}-20\d{2}$/.test(academicYear)) return fail(res,400,"Enter a valid student status and academic year.");
      const current=database.prepare("SELECT status,program FROM institution_student_profiles WHERE institution_id=? AND user_id=?").get(institutionId,userId);
      const previousStatus=current?.status||"active";
      const previousProgram=current?.program||"";
      const programChanged=previousProgram!==program;
      if(status!==previousStatus&&statusReason.length<5) return fail(res,400,"A status-change reason of at least 5 characters is required.");
      const timestamp=iso();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare(`INSERT INTO institution_student_profiles(institution_id,user_id,student_number,department,program,academic_year,status,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(institution_id,user_id) DO UPDATE SET student_number=excluded.student_number,department=excluded.department,program=excluded.program,academic_year=excluded.academic_year,status=excluded.status,updated_at=excluded.updated_at`)
          .run(institutionId,userId,studentNumber||null,department||null,program||null,academicYear||null,status,timestamp,timestamp);
        const membershipStatus=["suspended","withdrawn","graduated"].includes(status)?"suspended":"active";
        database.prepare("UPDATE institution_memberships SET status=?,updated_at=? WHERE id=?").run(membershipStatus,timestamp,membership.id);
        if(status!==previousStatus) database.prepare("INSERT INTO institution_student_status_history(id,institution_id,student_user_id,from_status,to_status,reason,actor_user_id,changed_at) VALUES(?,?,?,?,?,?,?,?)")
          .run(crypto.randomUUID(),institutionId,userId,previousStatus,status,statusReason,req.user.id,timestamp);
        audit(institutionId,req.user.id,programChanged?"student_class_or_program_updated":"student_profile_updated","student",userId,{status,previousStatus,membershipStatus,statusReasonProvided:status!==previousStatus,previousProgram,nextProgram:program,programChanged});
        if(["graduated","withdrawn"].includes(status)&&!["graduated","withdrawn"].includes(previousStatus)){
          const enrollmentResult=database.prepare("UPDATE institution_course_enrollments SET status='withdrawn',updated_at=? WHERE institution_id=? AND student_user_id=? AND status='enrolled'").run(timestamp,institutionId,userId);
          let parentResult={changes:0};
          if(tableExists("institution_parent_links")){
            const parentLinks=database.prepare("SELECT id,parent_user_id FROM institution_parent_links WHERE institution_id=? AND student_user_id=? AND status='active'").all(institutionId,userId);
            parentResult=database.prepare("UPDATE institution_parent_links SET status='revoked',revoked_at=? WHERE institution_id=? AND student_user_id=? AND status='active'").run(timestamp,institutionId,userId);
            if(tableExists("institution_parent_portal_audit")) for(const link of parentLinks) database.prepare("INSERT INTO institution_parent_portal_audit(id,institution_id,actor_user_id,parent_user_id,student_user_id,action,created_at) VALUES(?,?,?,?,?,'parent_link_revoked',?)").run(crypto.randomUUID(),institutionId,req.user.id,link.parent_user_id,userId,timestamp);
          }
          let fileConsentsRevoked=0;
          if(tableExists("institution_review_submissions")){
            const consentedSubmissions=database.prepare("SELECT id,status FROM institution_review_submissions WHERE institution_id=? AND student_user_id=? AND file_access_consented_at IS NOT NULL").all(institutionId,userId);
            fileConsentsRevoked=database.prepare("UPDATE institution_review_submissions SET file_access_consented_at=NULL,file_access_consent_version=NULL,file_access_expires_at=NULL,updated_at=? WHERE institution_id=? AND student_user_id=? AND file_access_consented_at IS NOT NULL").run(timestamp,institutionId,userId).changes;
            if(tableExists("institution_review_audit")) for(const submission of consentedSubmissions) database.prepare("INSERT INTO institution_review_audit(id,submission_id,institution_id,actor_user_id,action,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?)").run(crypto.randomUUID(),submission.id,institutionId,req.user.id,"student_file_access_revoked",submission.status,submission.status,timestamp);
          }
          audit(institutionId,req.user.id,"student_offboarded","student",userId,{status,reason:statusReason,courseEnrollmentsWithdrawn:enrollmentResult.changes,parentLinksRevoked:parentResult.changes,fileConsentsRevoked,retentionStatus:"retained",automaticDeletion:false});
        }
        database.exec("COMMIT");
      } catch(error) { try{database.exec("ROLLBACK");}catch{} throw error; }
      res.setHeader("Cache-Control","private, no-store");res.json({success:true});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/staff", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only"].includes(member.role)) return fail(res,403,"Staff directory access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"staff_management")) return fail(res,403,"Staff management is not enabled.","FEATURE_NOT_ENTITLED");
      const staff=database.prepare("SELECT id,full_name AS fullName,email,employee_code AS employeeCode,department,designation,status,created_at AS createdAt FROM institution_staff WHERE institution_id=? ORDER BY full_name COLLATE NOCASE LIMIT 500").all(institutionId);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,staff});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/staff", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"staff_management"))return;
      const fullName=safeText(req.body?.fullName,120),email=safeText(req.body?.email,254).toLowerCase(),employeeCode=safeText(req.body?.employeeCode,60),department=safeText(req.body?.department,100),designation=safeText(req.body?.designation,100);
      if(fullName.length<2||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return fail(res,400,"Enter a valid staff name and email.");
      const staffId=id(),now=iso();
      database.prepare("INSERT INTO institution_staff(id,institution_id,full_name,email,employee_code,department,designation,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)")
        .run(staffId,institutionId,fullName,email||null,employeeCode||null,department||null,designation||null,req.user.id,now,now);
      audit(institutionId,req.user.id,"staff_created","staff",staffId);
      res.status(201).json({success:true,staff:{id:staffId,fullName,email,employeeCode,department,designation,status:"active"}});
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"That employee code is already in use.");next(error);}
  });
  app.patch("/api/institutions/:institutionId/staff/:staffId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"staff_management"))return;
      const staffId=safeText(req.params.staffId,128),row=database.prepare("SELECT id,full_name AS fullName,email,employee_code AS employeeCode,department,designation,status FROM institution_staff WHERE id=? AND institution_id=?").get(staffId,institutionId);
      if(!row)return fail(res,404,"Staff record was not found.");
      const fullName=safeText(req.body?.fullName??row.fullName,120),email=safeText(req.body?.email??row.email,254).toLowerCase(),employeeCode=safeText(req.body?.employeeCode??row.employeeCode,60),department=safeText(req.body?.department??row.department,100),designation=safeText(req.body?.designation??row.designation,100),status=req.body?.status===undefined?null:safeText(req.body.status,20);
      if(fullName.length<2||email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return fail(res,400,"Enter a valid staff name and email.");
      if(status!==null&&!["active","inactive"].includes(status))return fail(res,400,"Choose active or inactive status.");
      const timestamp=iso();
      database.prepare("UPDATE institution_staff SET full_name=?,email=?,employee_code=?,department=?,designation=?,status=COALESCE(?,status),updated_at=? WHERE id=? AND institution_id=?")
        .run(fullName,email||null,employeeCode||null,department||null,designation||null,status,timestamp,staffId,institutionId);
      audit(institutionId,req.user.id,status===null?"staff_profile_updated":"staff_record_updated","staff",staffId,{status:status||undefined});
      res.setHeader("Cache-Control","private, no-store");res.json({success:true});
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"That employee code is already in use.");next(error);}
  });

  app.get("/api/institutions/:institutionId/courses", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Course access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const studentOnly=member.role==="student";
      const courses=database.prepare("SELECT c.id,c.course_code AS courseCode,c.title,c.department,c.academic_year AS academicYear FROM institution_courses c WHERE c.institution_id=? "+(studentOnly?"AND EXISTS (SELECT 1 FROM institution_course_enrollments e WHERE e.course_id=c.id AND e.student_user_id=? AND e.status='enrolled') ":"")+"ORDER BY c.title LIMIT 300").all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,courses});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/courses", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const courseCode=safeText(req.body?.courseCode,30).toUpperCase(),title=safeText(req.body?.title,120),department=safeText(req.body?.department,100),academicYear=safeText(req.body?.academicYear,20);
      if(!/^[A-Z0-9_-]{2,30}$/.test(courseCode)||title.length<2||!/^20\d{2}-20\d{2}$/.test(academicYear))return fail(res,400,"Enter a valid course code, title and academic year.");
      const courseId=id(),now=iso();
      database.prepare("INSERT INTO institution_courses(id,institution_id,course_code,title,department,academic_year,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(courseId,institutionId,courseCode,title,department||null,academicYear,req.user.id,now,now);
      audit(institutionId,req.user.id,"course_created","course",courseId);
      res.status(201).json({success:true,course:{id:courseId,courseCode,title,department,academicYear}});
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"That course code already exists for this academic year.");next(error);}
  });
  app.get("/api/institutions/:institutionId/sections", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Academic section access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const studentOnly=member.role==="student";
      const sections=database.prepare(`
        SELECT s.id,s.course_id AS courseId,c.course_code AS courseCode,c.title AS courseTitle,
          s.section_code AS sectionCode,s.section_name AS sectionName,s.capacity,s.status,
          (SELECT COUNT(*) FROM institution_course_enrollments e WHERE e.section_id=s.id AND e.status='enrolled') AS enrolledCount
        FROM institution_course_sections s JOIN institution_courses c ON c.id=s.course_id
        WHERE s.institution_id=? ${studentOnly?"AND EXISTS (SELECT 1 FROM institution_course_enrollments e WHERE e.section_id=s.id AND e.student_user_id=? AND e.status='enrolled') ":""}
        ORDER BY c.title,s.section_code LIMIT 1000
      `).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,sections});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/sections", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const courseId=safeText(req.body?.courseId,128),sectionCode=safeText(req.body?.sectionCode,24).toUpperCase();
      const sectionName=safeText(req.body?.sectionName,80),capacityRaw=req.body?.capacity;
      const capacity=capacityRaw===""||capacityRaw===null||capacityRaw===undefined?null:Number(capacityRaw);
      if(!database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId))return fail(res,404,"Course was not found in this institution.");
      if(!/^[A-Z0-9_-]{1,24}$/.test(sectionCode)||sectionName.length<1||capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity>10000))return fail(res,400,"Enter a valid section code, name and optional positive capacity.");
      const sectionId=id(),now=iso();
      database.prepare("INSERT INTO institution_course_sections(id,institution_id,course_id,section_code,section_name,capacity,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,'active',?,?,?)")
        .run(sectionId,institutionId,courseId,sectionCode,sectionName,capacity,req.user.id,now,now);
      audit(institutionId,req.user.id,"course_section_created","course_section",sectionId,{courseId,sectionCode,capacity});
      res.status(201).json({success:true,section:{id:sectionId,courseId,sectionCode,sectionName,capacity,status:"active",enrolledCount:0}});
    }catch(error){if(String(error?.code||"").includes("CONSTRAINT")||error?.errcode===2067||/UNIQUE constraint failed/i.test(String(error?.message||"")))return fail(res,409,"That section code already exists for this course.");next(error);}
  });
  app.patch("/api/institutions/:institutionId/sections/:sectionId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const sectionId=safeText(req.params.sectionId,128),row=database.prepare("SELECT id,capacity FROM institution_course_sections WHERE id=? AND institution_id=?").get(sectionId,institutionId);
      if(!row)return fail(res,404,"Course section was not found.");
      const status=safeText(req.body?.status,20),capacityRaw=req.body?.capacity;
      const capacity=capacityRaw===""||capacityRaw===null||capacityRaw===undefined?null:Number(capacityRaw);
      const enrolled=Number(database.prepare("SELECT COUNT(*) AS n FROM institution_course_enrollments WHERE section_id=? AND status='enrolled'").get(sectionId).n);
      if(!["active","inactive"].includes(status)||capacity!==null&&(!Number.isSafeInteger(capacity)||capacity<1||capacity<enrolled||capacity>10000))return fail(res,409,"Choose a valid status and a capacity that is not below current enrollment.");
      database.prepare("UPDATE institution_course_sections SET status=?,capacity=?,updated_at=? WHERE id=? AND institution_id=?").run(status,capacity,iso(),sectionId,institutionId);
      audit(institutionId,req.user.id,"course_section_updated","course_section",sectionId,{status,capacity});
      res.json({success:true,status,capacity,enrolledCount:enrolled});
    }catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/enrollments", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Course enrollment access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const studentOnly=member.role==="student";
      const rows=database.prepare(`
        SELECT e.id,e.course_id AS courseId,c.course_code AS courseCode,c.title AS courseTitle,
          e.section_id AS sectionId,cs.section_code AS sectionCode,cs.section_name AS sectionName,
          e.student_user_id AS studentUserId,u.email AS studentEmail,e.status,e.enrolled_at AS enrolledAt
        FROM institution_course_enrollments e
        JOIN institution_courses c ON c.id=e.course_id
        JOIN users u ON u.id=e.student_user_id
        LEFT JOIN institution_course_sections cs ON cs.id=e.section_id
        WHERE e.institution_id=? ${studentOnly?"AND e.student_user_id=?":""}
        ORDER BY c.title,u.email COLLATE NOCASE LIMIT 1000
      `).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,enrollments:rows});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/enrollments", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const courseId=safeText(req.body?.courseId,128),studentUserId=safeText(req.body?.studentUserId,128),sectionId=safeText(req.body?.sectionId,128);
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      const student=database.prepare("SELECT m.id FROM institution_memberships m LEFT JOIN institution_student_profiles p ON p.institution_id=m.institution_id AND p.user_id=m.user_id WHERE m.institution_id=? AND m.user_id=? AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'").get(institutionId,studentUserId);
      if(!course||!student)return fail(res,400,"Choose a course and an active student from this institution.");
      const section=sectionId?database.prepare("SELECT id FROM institution_course_sections WHERE id=? AND institution_id=? AND course_id=? AND status='active'").get(sectionId,institutionId,courseId):null;
      if(sectionId&&!section)return fail(res,400,"Choose an active section belonging to the selected course.");
      const existing=database.prepare("SELECT id,status FROM institution_course_enrollments WHERE course_id=? AND student_user_id=?").get(courseId,studentUserId);
      if(existing?.status==="enrolled")return fail(res,409,"This student is already enrolled in the selected course.");
      const now=iso(),enrollmentId=existing?.id||id();
      if(existing)database.prepare("UPDATE institution_course_enrollments SET status='enrolled',section_id=?,enrolled_at=?,created_by=?,updated_at=? WHERE id=? AND institution_id=?")
        .run(sectionId||null,now,req.user.id,now,enrollmentId,institutionId);
      else database.prepare("INSERT INTO institution_course_enrollments(id,institution_id,course_id,student_user_id,section_id,status,enrolled_at,created_by,updated_at) VALUES(?,?,?,?,?,'enrolled',?,?,?)")
        .run(enrollmentId,institutionId,courseId,studentUserId,sectionId||null,now,req.user.id,now);
      audit(institutionId,req.user.id,existing?"course_enrollment_reactivated":"course_student_enrolled","course_enrollment",enrollmentId,{courseId,studentUserId,sectionId:sectionId||null});
      res.status(existing?200:201).json({success:true,enrollment:{id:enrollmentId,courseId,studentUserId,sectionId:sectionId||null,status:"enrolled"}});
    }catch(error){
      if(String(error?.message||"").includes("INVALID_INSTITUTION_STUDENT_ENROLLMENT"))return fail(res,400,"Only an active student in this institution can be enrolled.");
      if(String(error?.message||"").includes("INVALID_OR_FULL_INSTITUTION_SECTION"))return fail(res,409,"The selected section is inactive, full or does not belong to this course.");
      if(String(error?.message||"").includes("STUDENT_TIMETABLE_OVERLAP"))return fail(res,409,"This student already has another enrolled class at the selected time.");
      if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This course enrollment conflicts with an existing record.");
      next(error);
    }
  });
  app.delete("/api/institutions/:institutionId/enrollments/:enrollmentId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const enrollmentId=safeText(req.params.enrollmentId,128),row=database.prepare("SELECT id,status FROM institution_course_enrollments WHERE id=? AND institution_id=?").get(enrollmentId,institutionId);
      if(!row)return fail(res,404,"Course enrollment was not found.");
      if(row.status!=="enrolled")return fail(res,409,"Only an active enrollment can be withdrawn.");
      database.prepare("UPDATE institution_course_enrollments SET status='withdrawn',updated_at=? WHERE id=? AND institution_id=?").run(iso(),enrollmentId,institutionId);
      audit(institutionId,req.user.id,"course_student_withdrawn","course_enrollment",enrollmentId);
      res.json({success:true,status:"withdrawn"});
    }catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/timetable", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Timetable access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const studentOnly=member.role==="student";
      const rows=database.prepare(`SELECT t.id,t.course_id AS courseId,c.course_code AS courseCode,c.title AS courseTitle,t.weekday,t.starts_at AS startsAt,t.ends_at AS endsAt,t.room,t.staff_id AS staffId,s.full_name AS staffName
        FROM institution_timetable_entries t JOIN institution_courses c ON c.id=t.course_id LEFT JOIN institution_staff s ON s.id=t.staff_id
        WHERE t.institution_id=? ${studentOnly?"AND EXISTS (SELECT 1 FROM institution_course_enrollments e WHERE e.course_id=t.course_id AND e.student_user_id=? AND e.status='enrolled') ":""}ORDER BY t.weekday,t.starts_at LIMIT 500`).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,entries:rows});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/timetable", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const courseId=safeText(req.body?.courseId,128),weekday=Number(req.body?.weekday),startsAt=safeText(req.body?.startsAt,5),endsAt=safeText(req.body?.endsAt,5),room=safeText(req.body?.room,80),staffId=safeText(req.body?.staffId,128);
      if(!Number.isInteger(weekday)||weekday<1||weekday>7||!/^([01]\d|2[0-3]):[0-5]\d$/.test(startsAt)||!/^([01]\d|2[0-3]):[0-5]\d$/.test(endsAt)||startsAt>=endsAt)return fail(res,400,"Choose a weekday and a valid start/end time.");
      if(!database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId))return fail(res,404,"Course was not found in this institution.");
      if(staffId&&!database.prepare("SELECT id FROM institution_staff WHERE id=? AND institution_id=? AND status='active'").get(staffId,institutionId))return fail(res,404,"Active staff member was not found in this institution.");
      const overlap=database.prepare("SELECT id FROM institution_timetable_entries WHERE institution_id=? AND weekday=? AND starts_at<? AND ends_at>? AND ((?<>'' AND COALESCE(room,'')=?) OR (?<>'' AND staff_id=?))").get(institutionId,weekday,endsAt,startsAt,room,room,staffId,staffId);
      if(overlap)return fail(res,409,"This time overlaps another timetable entry. Choose a different time.");
      const entryId=id(),now=iso();
      database.prepare("INSERT INTO institution_timetable_entries(id,institution_id,course_id,weekday,starts_at,ends_at,room,staff_id,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(entryId,institutionId,courseId,weekday,startsAt,endsAt,room||null,staffId||null,req.user.id,now,now);
      audit(institutionId,req.user.id,"timetable_entry_created","timetable",entryId,{courseId,weekday,startsAt,endsAt,room,staffId:staffId||null});
      res.status(201).json({success:true,entry:{id:entryId,courseId,weekday,startsAt,endsAt,room,staffId:staffId||null}});
    }catch(error){if(String(error?.message||"").includes("STUDENT_TIMETABLE_OVERLAP"))return fail(res,409,"An enrolled student already has another class during this time.");if(String(error?.code||"").includes("CONSTRAINT")||String(error?.message||"").includes("TIMETABLE_RESOURCE_OVERLAP"))return fail(res,409,"The selected room or faculty member already has a class during this time.");next(error);}
  });
  app.delete("/api/institutions/:institutionId/timetable/:entryId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics"))return;
      const entryId=safeText(req.params.entryId,128),row=database.prepare("SELECT id FROM institution_timetable_entries WHERE id=? AND institution_id=?").get(entryId,institutionId);
      if(!row)return fail(res,404,"Timetable entry was not found.");
      database.prepare("DELETE FROM institution_timetable_entries WHERE id=? AND institution_id=?").run(entryId,institutionId);
      audit(institutionId,req.user.id,"timetable_entry_deleted","timetable",entryId);
      res.json({success:true});
    }catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/courses/:courseId/attendance", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),courseId=safeText(req.params.courseId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Attendance access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);if(!course)return fail(res,404,"Course was not found.");
      const isStudent=member.role==="student";
      const rows=database.prepare("SELECT student_user_id AS studentUserId,attendance_date AS date,status FROM institution_attendance WHERE institution_id=? AND course_id=? "+(isStudent?"AND student_user_id=? AND EXISTS (SELECT 1 FROM institution_course_enrollments e WHERE e.institution_id=? AND e.course_id=? AND e.student_user_id=? AND e.status='enrolled') ":"")+"ORDER BY attendance_date DESC LIMIT 500").all(...(isStudent?[institutionId,courseId,req.user.id,institutionId,courseId,req.user.id]:[institutionId,courseId]));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,attendance:rows});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/courses/:courseId/attendance", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics",["institution_admin","reviewer"]))return;
      const courseId=safeText(req.params.courseId,128),studentUserId=safeText(req.body?.studentUserId,128),date=safeText(req.body?.date,10),status=safeText(req.body?.status,20);
      if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!["present","absent","late","excused"].includes(status))return fail(res,400,"Enter a valid date and attendance status.");
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      const student=database.prepare("SELECT m.id FROM institution_memberships m LEFT JOIN institution_student_profiles p ON p.institution_id=m.institution_id AND p.user_id=m.user_id WHERE m.institution_id=? AND m.user_id=? AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'").get(institutionId,studentUserId);
      if(!course||!student)return fail(res,404,"Course or active student membership was not found.");
      const enrollment=database.prepare("SELECT id FROM institution_course_enrollments WHERE institution_id=? AND course_id=? AND student_user_id=? AND status='enrolled'").get(institutionId,courseId,studentUserId);
      if(!enrollment)return fail(res,409,"The student must be actively enrolled in this course before attendance can be marked.");
      const now=iso(),attendanceId=id();
      database.prepare(`INSERT INTO institution_attendance(id,institution_id,course_id,student_user_id,attendance_date,status,marked_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(course_id,student_user_id,attendance_date) DO UPDATE SET status=excluded.status,marked_by=excluded.marked_by,updated_at=excluded.updated_at`)
        .run(attendanceId,institutionId,courseId,studentUserId,date,status,req.user.id,now,now);
      const saved=database.prepare("SELECT id FROM institution_attendance WHERE course_id=? AND student_user_id=? AND attendance_date=?").get(courseId,studentUserId,date);
      audit(institutionId,req.user.id,"attendance_recorded","attendance",saved?.id||attendanceId,{courseId,studentUserId,date,status});
      res.status(201).json({success:true});
    }catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/courses/:courseId/attendance/roster", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),courseId=safeText(req.params.courseId,128);
      if(!access(req,res,institutionId,"academics",["institution_admin","reviewer"]))return;
      const date=safeText(req.query.date,10);
      const parsedDate=Date.parse(date+"T00:00:00.000Z");
      if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsedDate)||new Date(parsedDate).toISOString().slice(0,10)!==date)return fail(res,400,"Enter a valid attendance date.");
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      if(!course)return fail(res,404,"Course was not found.");
      const roster=database.prepare(`
        SELECT e.student_user_id AS studentUserId,u.email AS studentEmail,
          COALESCE(p.student_number,'') AS studentNumber,
          a.status AS attendanceStatus
        FROM institution_course_enrollments e
        JOIN institution_memberships m ON m.institution_id=e.institution_id AND m.user_id=e.student_user_id
        JOIN users u ON u.id=e.student_user_id
        LEFT JOIN institution_student_profiles p ON p.institution_id=e.institution_id AND p.user_id=e.student_user_id
        LEFT JOIN institution_attendance a ON a.institution_id=e.institution_id AND a.course_id=e.course_id
          AND a.student_user_id=e.student_user_id AND a.attendance_date=?
        WHERE e.institution_id=? AND e.course_id=? AND e.status='enrolled'
          AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'
        ORDER BY COALESCE(p.student_number,''),u.email LIMIT 10000
      `).all(date,institutionId,courseId);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,date,roster});
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/courses/:courseId/attendance/bulk", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);
      if(!access(req,res,institutionId,"academics",["institution_admin","reviewer"]))return;
      const courseId=safeText(req.params.courseId,128),date=safeText(req.body?.date,10),records=req.body?.records;
      const parsedDate=Date.parse(date+"T00:00:00.000Z");
      if(!/^20\d{2}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsedDate)||new Date(parsedDate).toISOString().slice(0,10)!==date)
        return fail(res,400,"Enter a valid attendance date.");
      if(!Array.isArray(records)||records.length<1||records.length>10000)
        return fail(res,400,"Submit between 1 and 10,000 attendance records.");
      const seen=new Set();
      for(const row of records){
        const studentUserId=safeText(row?.studentUserId,128),status=safeText(row?.status,20);
        if(!studentUserId||!["present","absent","late","excused"].includes(status)||seen.has(studentUserId))
          return fail(res,400,"Each student must appear once with a valid attendance status.");
        seen.add(studentUserId);
      }
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      if(!course)return fail(res,404,"Course was not found.");
      const findEnrollment=database.prepare(`
        SELECT e.student_user_id AS studentUserId FROM institution_course_enrollments e
        JOIN institution_memberships m ON m.institution_id=e.institution_id AND m.user_id=e.student_user_id
        LEFT JOIN institution_student_profiles p ON p.institution_id=e.institution_id AND p.user_id=e.student_user_id
        WHERE e.institution_id=? AND e.course_id=? AND e.student_user_id=? AND e.status='enrolled'
          AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'
      `);
      const validated=records.map(row=>({studentUserId:safeText(row.studentUserId,128),status:safeText(row.status,20)}));
      for(const row of validated)if(!findEnrollment.get(institutionId,courseId,row.studentUserId))
        return fail(res,409,"Every student must have an active enrollment in this course. No attendance was saved.");
      const now=iso();
      database.exec("BEGIN IMMEDIATE");
      try{
        const invalidEnrollment=validated.find(row=>!findEnrollment.get(institutionId,courseId,row.studentUserId));
        if(invalidEnrollment){database.exec("ROLLBACK");return fail(res,409,"Every student must have an active enrollment in this course. No attendance was saved.");}
        const upsert=database.prepare(`
          INSERT INTO institution_attendance(id,institution_id,course_id,student_user_id,attendance_date,status,marked_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?)
          ON CONFLICT(course_id,student_user_id,attendance_date)
          DO UPDATE SET status=excluded.status,marked_by=excluded.marked_by,updated_at=excluded.updated_at
        `);
        for(const row of validated){
          upsert.run(id(),institutionId,courseId,row.studentUserId,date,row.status,req.user.id,now,now);
          const saved=database.prepare("SELECT id FROM institution_attendance WHERE course_id=? AND student_user_id=? AND attendance_date=?").get(courseId,row.studentUserId,date);
          audit(institutionId,req.user.id,"attendance_recorded","attendance",saved.id,{courseId,studentUserId:row.studentUserId,date,status:row.status,source:"bulk"});
        }
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      res.status(201).json({success:true,savedCount:validated.length,date});
    }catch(error){next(error);}
  });

  // Staff attendance uses a short-lived server-issued QR challenge. The native app
  // accepts scans only from its live camera preview; the server rejects expired,
  // rotated, cross-institution, unentitled and duplicate check-ins.
  const attendanceStaffRoles = ["institution_admin", "reviewer", "warden", "staff"];
  const attendanceManagerRoles = ["institution_admin", "reviewer", "warden"];
  function attendanceMembership(req, res, institutionId, roles = attendanceStaffRoles) {
    if (!hasInstitutionFeature(institutionId, "academics") && !hasInstitutionFeature(institutionId, "staff_management")) {
      fail(res, 403, "Staff attendance is not enabled for this institution.", "FEATURE_NOT_ENTITLED");
      return null;
    }
    const member = getInstitutionMembership(req.user.id, institutionId);
    if (!member || member.status !== "active" || !roles.includes(member.role)) {
      fail(res, 403, "Active institution staff access is required for attendance.");
      return null;
    }
    return member;
  }

  app.post("/api/institutions/:institutionId/attendance/sessions", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceManagerRoles)) return;
      const title = safeText(req.body?.title,100);
      if (title.length < 2) return fail(res,400,"Enter an attendance session name between 2 and 100 characters.");
      const sessionId = id(), now = Date.now();
      const createdAt = new Date(now).toISOString(), expiresAt = new Date(now + 12 * 60 * 60 * 1000).toISOString();
      const recentStartCount = database.prepare("SELECT COUNT(*) AS count FROM institution_attendance_sessions WHERE created_by=? AND created_at>=?")
        .get(req.user.id,new Date(now - 60 * 60 * 1000).toISOString()).count;
      if (Number(recentStartCount) >= 20) return fail(res,429,"Too many attendance sessions were started recently. Try again later.","ATTENDANCE_SESSION_RATE_LIMIT");
      database.prepare("INSERT INTO institution_attendance_sessions(id,institution_id,title,status,created_by,created_at,expires_at) VALUES(?,?,?,'open',?,?,?)")
        .run(sessionId,institutionId,title,req.user.id,createdAt,expiresAt);
      audit(institutionId,req.user.id,"staff_attendance_session_started","attendance_session",sessionId,{title});
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,session:{id:sessionId,title,status:"open",createdAt,expiresAt}});
    } catch(error) { next(error); }
  });

  app.get("/api/institutions/:institutionId/attendance/sessions", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceManagerRoles)) return;
      const now = iso();
      database.prepare("UPDATE institution_attendance_sessions SET status='closed',closed_at=expires_at WHERE institution_id=? AND status='open' AND expires_at<=?")
        .run(institutionId,now);
      const sessions = database.prepare(`
        SELECT s.id,s.title,s.status,s.created_at AS createdAt,s.expires_at AS expiresAt,s.closed_at AS closedAt,
          COUNT(a.id) AS checkInCount
        FROM institution_attendance_sessions s
        LEFT JOIN institution_staff_qr_attendance a ON a.session_id=s.id
        WHERE s.institution_id=?
        GROUP BY s.id
        ORDER BY s.created_at DESC LIMIT 50
      `).all(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,sessions});
    } catch(error) { next(error); }
  });

  app.post("/api/institutions/:institutionId/attendance/sessions/:sessionId/qr", enforceSameOrigin, requireAuth, requireMfaProduction, async (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128), sessionId = safeText(req.params.sessionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceManagerRoles)) return;
      const session = database.prepare("SELECT id,title,status,expires_at AS expiresAt FROM institution_attendance_sessions WHERE id=? AND institution_id=?").get(sessionId,institutionId);
      const now = Date.now();
      if (!session || session.status !== "open" || Date.parse(session.expiresAt) <= now) return fail(res,404,"This attendance session is no longer open.");
      const latestChallenge = database.prepare("SELECT created_at AS createdAt FROM institution_attendance_qr_challenges WHERE session_id=? ORDER BY created_at DESC LIMIT 1").get(sessionId);
      if (latestChallenge && now - Date.parse(latestChallenge.createdAt) < 8_000) return fail(res,429,"Wait for the current QR refresh interval before requesting another code.","ATTENDANCE_QR_RATE_LIMIT");
      const token = crypto.randomBytes(32).toString("base64url");
      const tokenHash = crypto.createHash("sha256").update(token).digest("hex");
      const challengeId = id(), createdAt = new Date(now).toISOString(), expiresAt = new Date(now + 20_000).toISOString();
      const cleanupBefore = new Date(now - 24 * 60 * 60 * 1000).toISOString();
      database.prepare(`DELETE FROM institution_attendance_qr_challenges
        WHERE session_id=? AND expires_at<? AND id NOT IN (
          SELECT challenge_id FROM institution_staff_qr_attendance
        )`).run(sessionId,cleanupBefore);
      database.prepare("UPDATE institution_attendance_qr_challenges SET revoked_at=? WHERE session_id=? AND revoked_at IS NULL")
        .run(createdAt,sessionId);
      database.prepare("INSERT INTO institution_attendance_qr_challenges(id,session_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?)")
        .run(challengeId,sessionId,tokenHash,createdAt,expiresAt);
      const qrValue = `secureid://attendance/${token}`;
      const qrCodeDataUrl = await QRCode.toDataURL(qrValue,{errorCorrectionLevel:"M",margin:2,width:640,color:{dark:"#071323",light:"#FFFFFF"}});
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,challenge:{qrValue,qrCodeDataUrl,expiresAt,sessionTitle:session.title}});
    } catch(error) { next(error); }
  });

  app.post("/api/institutions/attendance/check-in", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const qrValue = String(req.body?.qrValue || "");
      const match = /^secureid:\/\/attendance\/([A-Za-z0-9_-]{40,64})$/.exec(qrValue);
      if (!match) return fail(res,400,"This is not a valid SecureID live attendance QR.","INVALID_ATTENDANCE_QR");
      const tokenHash = crypto.createHash("sha256").update(match[1]).digest("hex"), now = Date.now();
      const challenge = database.prepare(`
        SELECT c.id AS challengeId,c.expires_at AS challengeExpiresAt,s.id AS sessionId,s.institution_id AS institutionId,
          s.title,s.status AS sessionStatus,s.expires_at AS sessionExpiresAt
        FROM institution_attendance_qr_challenges c
        JOIN institution_attendance_sessions s ON s.id=c.session_id
        WHERE c.token_hash=? AND c.revoked_at IS NULL
      `).get(tokenHash);
      if (!challenge || Date.parse(challenge.challengeExpiresAt) <= now || challenge.sessionStatus !== "open" || Date.parse(challenge.sessionExpiresAt) <= now) {
        return fail(res,410,"This attendance QR has expired or rotated. Scan the current code.","ATTENDANCE_QR_EXPIRED");
      }
      if (!attendanceMembership(req,res,challenge.institutionId,attendanceStaffRoles)) return;
      const existing = database.prepare("SELECT checked_in_at AS checkedInAt FROM institution_staff_qr_attendance WHERE session_id=? AND user_id=?")
        .get(challenge.sessionId,req.user.id);
      if (existing) return fail(res,409,"Attendance is already recorded for this session.","ATTENDANCE_ALREADY_RECORDED");
      const checkedInAt = new Date(now).toISOString(), attendanceId = id();
      database.prepare("INSERT INTO institution_staff_qr_attendance(id,institution_id,session_id,user_id,challenge_id,checked_in_at) VALUES(?,?,?,?,?,?)")
        .run(attendanceId,challenge.institutionId,challenge.sessionId,req.user.id,challenge.challengeId,checkedInAt);
      audit(challenge.institutionId,req.user.id,"staff_attendance_checked_in","staff_attendance",attendanceId,{sessionId:challenge.sessionId});
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({success:true,attendance:{id:attendanceId,sessionId:challenge.sessionId,sessionTitle:challenge.title,checkedInAt}});
    } catch(error) {
      if (String(error?.code || "").includes("CONSTRAINT")) return fail(res,409,"Attendance is already recorded for this session.","ATTENDANCE_ALREADY_RECORDED");
      next(error);
    }
  });

  app.get("/api/institutions/:institutionId/attendance/my", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceStaffRoles)) return;
      const attendance = database.prepare(`
        SELECT a.id,a.checked_in_at AS checkedInAt,s.id AS sessionId,s.title AS sessionTitle
        FROM institution_staff_qr_attendance a JOIN institution_attendance_sessions s ON s.id=a.session_id
        WHERE a.institution_id=? AND a.user_id=? ORDER BY a.checked_in_at DESC LIMIT 100
      `).all(institutionId,req.user.id);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,attendance});
    } catch(error) { next(error); }
  });

  app.get("/api/institutions/:institutionId/attendance/sessions/:sessionId/records", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128), sessionId = safeText(req.params.sessionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceManagerRoles)) return;
      const session = database.prepare("SELECT id FROM institution_attendance_sessions WHERE id=? AND institution_id=?").get(sessionId,institutionId);
      if (!session) return fail(res,404,"Attendance session was not found.");
      const records = database.prepare(`
        SELECT a.user_id AS userId,u.email,a.checked_in_at AS checkedInAt
        FROM institution_staff_qr_attendance a JOIN users u ON u.id=a.user_id
        WHERE a.session_id=? AND a.institution_id=? ORDER BY a.checked_in_at
      `).all(sessionId,institutionId);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,records});
    } catch(error) { next(error); }
  });

  app.post("/api/institutions/:institutionId/attendance/sessions/:sessionId/close", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId = safeText(req.params.institutionId,128), sessionId = safeText(req.params.sessionId,128);
      if (!attendanceMembership(req,res,institutionId,attendanceManagerRoles)) return;
      const session = database.prepare("SELECT id,status FROM institution_attendance_sessions WHERE id=? AND institution_id=?").get(sessionId,institutionId);
      if (!session) return fail(res,404,"Attendance session was not found.");
      if (session.status === "open") {
        const now = iso();
        database.prepare("UPDATE institution_attendance_sessions SET status='closed',closed_at=? WHERE id=? AND institution_id=?").run(now,sessionId,institutionId);
        database.prepare("UPDATE institution_attendance_qr_challenges SET revoked_at=? WHERE session_id=? AND revoked_at IS NULL").run(now,sessionId);
        audit(institutionId,req.user.id,"staff_attendance_session_closed","attendance_session",sessionId);
      }
      return res.json({success:true,status:"closed"});
    } catch(error) { next(error); }
  });

  ensureInstitutionFeeWaiverSchema(database);
  ensureInstitutionFeeInstallmentSchema(database);
  app.get("/api/institutions/:institutionId/finance", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","student"].includes(member.role))return fail(res,403,"Finance access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"finance"))return fail(res,403,"Finance is not enabled.","FEATURE_NOT_ENTITLED");
      const studentOnly=member.role==="student";
      const invoices=database.prepare(`
        SELECT i.id,i.student_user_id AS studentUserId,u.email AS studentEmail,i.fee_head AS feeHead,
          i.description,i.amount_paise AS amountPaise,i.due_date AS dueDate,i.status,i.created_at AS createdAt,
          MAX(0,COALESCE((SELECT SUM(p.amount_paise) FROM institution_fee_payments p WHERE p.invoice_id=i.id AND p.institution_id=i.institution_id AND p.student_user_id=i.student_user_id),0)-COALESCE((SELECT SUM(r.amount_paise) FROM institution_fee_refund_requests r WHERE r.invoice_id=i.id AND r.institution_id=i.institution_id AND r.student_user_id=i.student_user_id AND r.status='recorded'),0)) AS paidPaise,
          COALESCE((SELECT SUM(r.amount_paise) FROM institution_fee_refund_requests r WHERE r.invoice_id=i.id AND r.institution_id=i.institution_id AND r.student_user_id=i.student_user_id AND r.status='recorded'),0) AS refundedPaise,
          COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.invoice_id=i.id AND w.institution_id=i.institution_id AND w.student_user_id=i.student_user_id AND w.status='approved'),0) AS waivedPaise,
          COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.invoice_id=i.id AND w.institution_id=i.institution_id AND w.student_user_id=i.student_user_id AND w.status='requested'),0) AS pendingWaiverPaise,
          MAX(0,i.amount_paise-MAX(0,COALESCE((SELECT SUM(p.amount_paise) FROM institution_fee_payments p WHERE p.invoice_id=i.id AND p.institution_id=i.institution_id AND p.student_user_id=i.student_user_id),0)-COALESCE((SELECT SUM(r.amount_paise) FROM institution_fee_refund_requests r WHERE r.invoice_id=i.id AND r.institution_id=i.institution_id AND r.student_user_id=i.student_user_id AND r.status='recorded'),0))-COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.invoice_id=i.id AND w.institution_id=i.institution_id AND w.student_user_id=i.student_user_id AND w.status='approved'),0)) AS outstandingPaise
        FROM institution_fee_invoices i JOIN users u ON u.id=i.student_user_id
        WHERE i.institution_id=? ${studentOnly?"AND i.student_user_id=?":""}
        ORDER BY i.created_at DESC LIMIT 500
      `).all(...(studentOnly?[institutionId,req.user.id]:[institutionId]));
      for(const invoice of invoices){
        invoice.installments=database.prepare(`SELECT id,installment_number AS installmentNumber,amount_paise AS amountPaise,
          paid_paise AS paidPaise,waived_paise AS waivedPaise,due_date AS dueDate,status,paid_at AS paidAt
          FROM institution_fee_installments WHERE institution_id=? AND invoice_id=? ORDER BY installment_number`).all(institutionId,invoice.id);
      }
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,invoices});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/finance/invoices", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"finance"))return;
      const studentUserId=safeText(req.body?.studentUserId,128),feeHead=safeText(req.body?.feeHead,80),description=safeText(req.body?.description,300),dueDate=safeText(req.body?.dueDate,10);
      const amountPaise=Number(req.body?.amountPaise);
      const student=database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=? AND role='student' AND status='active'").get(institutionId,studentUserId);
      if(!student||feeHead.length<2||!Number.isSafeInteger(amountPaise)||amountPaise<1||amountPaise>100000000000||dueDate&&!/^20\d{2}-\d{2}-\d{2}$/.test(dueDate))return fail(res,400,"Enter a valid active student, fee head, amount in paise and due date.");
      const invoiceId=id(),now=iso();
      database.prepare("INSERT INTO institution_fee_invoices(id,institution_id,student_user_id,fee_head,description,amount_paise,due_date,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
        .run(invoiceId,institutionId,studentUserId,feeHead,description||null,amountPaise,dueDate||null,req.user.id,now,now);
      audit(institutionId,req.user.id,"fee_invoice_created","invoice",invoiceId,{studentUserId,amountPaise});
      res.status(201).json({success:true,invoice:{id:invoiceId,amountPaise,status:"unpaid"}});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/finance/invoices/:invoiceId/installments",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"finance"))return;
      const invoiceId=safeText(req.params.invoiceId,128),count=Number(req.body?.count),intervalDays=Number(req.body?.intervalDays??30),
        firstDueDate=safeText(req.body?.firstDueDate,10),idempotencyKey=safeText(req.get("Idempotency-Key")||req.body?.idempotencyKey,100);
      const firstDate=new Date(firstDueDate+"T00:00:00.000Z");
      if(!Number.isInteger(count)||count<2||count>12||!Number.isInteger(intervalDays)||intervalDays<7||intervalDays>90||
        !/^20\d{2}-\d{2}-\d{2}$/.test(firstDueDate)||Number.isNaN(firstDate.getTime())||firstDate.toISOString().slice(0,10)!==firstDueDate||idempotencyKey.length<12)
        return fail(res,400,"Choose 2–12 installments, a valid first due date, a 7–90 day interval and a unique idempotency key.");
      database.exec("BEGIN IMMEDIATE");
      try{
        const duplicate=database.prepare("SELECT invoice_id AS invoiceId FROM institution_fee_installments WHERE institution_id=? AND idempotency_key=? LIMIT 1").get(institutionId,idempotencyKey);
        if(duplicate){
          if(duplicate.invoiceId!==invoiceId){database.exec("ROLLBACK");return fail(res,409,"This idempotency key belongs to another invoice.");}
          const existing=database.prepare("SELECT id,installment_number AS installmentNumber,amount_paise AS amountPaise,due_date AS dueDate,paid_paise AS paidPaise,waived_paise AS waivedPaise,status FROM institution_fee_installments WHERE institution_id=? AND invoice_id=? ORDER BY installment_number").all(institutionId,invoiceId);
          database.exec("COMMIT");return res.json({success:true,duplicate:true,installments:existing});
        }
        const invoice=database.prepare("SELECT id,student_user_id AS studentUserId,amount_paise AS amountPaise,status FROM institution_fee_invoices WHERE id=? AND institution_id=?").get(invoiceId,institutionId);
        if(!invoice||invoice.status==="cancelled"){database.exec("ROLLBACK");return fail(res,404,"Invoice was not found or is cancelled.");}
        if(Number(invoice.amountPaise)<count){database.exec("ROLLBACK");return fail(res,409,"The invoice amount is too small for the selected number of installments.");}
        const grossPaid=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_payments WHERE institution_id=? AND invoice_id=?").get(institutionId,invoiceId).n);
        const refunded=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_refund_requests WHERE institution_id=? AND invoice_id=? AND status='recorded'").get(institutionId,invoiceId).n);
        const waived=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE institution_id=? AND invoice_id=? AND status='approved'").get(institutionId,invoiceId).n);
        if(Math.max(0,grossPaid-refunded)+waived>=Number(invoice.amountPaise)){database.exec("ROLLBACK");return fail(res,409,"This invoice is already fully settled and does not need an installment plan.");}
        const existingCount=Number(database.prepare("SELECT COUNT(*) AS n FROM institution_fee_installments WHERE institution_id=? AND invoice_id=?").get(institutionId,invoiceId).n);
        if(existingCount){database.exec("ROLLBACK");return fail(res,409,"An installment schedule already exists for this invoice.");}
        const baseAmount=Math.floor(Number(invoice.amountPaise)/count),remainder=Number(invoice.amountPaise)-baseAmount*count,timestamp=iso();
        for(let index=0;index<count;index++){
          const dueDate=new Date(firstDate.getTime()+index*intervalDays*86400000).toISOString().slice(0,10);
          const amountPaise=baseAmount+(index===count-1?remainder:0);
          database.prepare(`INSERT INTO institution_fee_installments
            (id,institution_id,invoice_id,student_user_id,installment_number,amount_paise,due_date,idempotency_key,created_at,updated_at)
            VALUES(?,?,?,?,?,?,?,?,?,?)`).run(id(),institutionId,invoiceId,invoice.studentUserId,index+1,amountPaise,dueDate,idempotencyKey,timestamp,timestamp);
        }
        reconcileInstitutionFeeInstallments(database,institutionId,invoiceId);
        audit(institutionId,req.user.id,"fee_installment_schedule_created","invoice",invoiceId,{count,intervalDays,firstDueDate,totalPaise:invoice.amountPaise});
        const installments=database.prepare(`SELECT id,installment_number AS installmentNumber,amount_paise AS amountPaise,
          paid_paise AS paidPaise,waived_paise AS waivedPaise,due_date AS dueDate,status,paid_at AS paidAt
          FROM institution_fee_installments WHERE institution_id=? AND invoice_id=? ORDER BY installment_number`).all(institutionId,invoiceId);
        database.exec("COMMIT");
        res.status(201).json({success:true,installments});
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
    }catch(error){if(error.status)return fail(res,error.status,error.message);if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This invoice already has an installment schedule.");next(error);}
  });

  app.post("/api/institutions/:institutionId/finance/invoices/:invoiceId/payments", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"finance"))return;
      const invoiceId=safeText(req.params.invoiceId,128),amountPaise=Number(req.body?.amountPaise),method=safeText(req.body?.method,20),reference=safeText(req.body?.reference,100),idempotencyKey=safeText(req.get("Idempotency-Key")||req.body?.idempotencyKey,100);
      if(!Number.isSafeInteger(amountPaise)||amountPaise<1||!["cash","upi","bank_transfer","card","other"].includes(method)||idempotencyKey.length<12)return fail(res,400,"Enter a valid payment amount, method and unique idempotency key.");
      const insert=()=>{
        const invoice=database.prepare("SELECT id,student_user_id,amount_paise,status FROM institution_fee_invoices WHERE id=? AND institution_id=?").get(invoiceId,institutionId);
        if(!invoice||invoice.status==="cancelled")throw Object.assign(new Error("Invoice was not found or is cancelled."),{status:404});
        const duplicate=database.prepare("SELECT id FROM institution_fee_payments WHERE institution_id=? AND idempotency_key=?").get(institutionId,idempotencyKey);
        if(duplicate)return {paymentId:duplicate.id,duplicate:true};
        const grossPaid=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_payments WHERE invoice_id=?").get(invoiceId).n);
        const refunded=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_refund_requests WHERE invoice_id=? AND status='recorded'").get(invoiceId).n);
        const paid=Math.max(0,grossPaid-refunded);
        const waived=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE invoice_id=? AND institution_id=? AND status='approved'").get(invoiceId,institutionId).n);
        if(paid+waived+amountPaise>Number(invoice.amount_paise))throw Object.assign(new Error("Payment exceeds the outstanding invoice balance after approved fee waivers."),{status:409});
        const paymentId=id(),now=iso();
        database.prepare("INSERT INTO institution_fee_payments(id,institution_id,invoice_id,student_user_id,amount_paise,method,reference,idempotency_key,received_by,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)")
          .run(paymentId,institutionId,invoiceId,invoice.student_user_id,amountPaise,method,reference||null,idempotencyKey,req.user.id,now);
        const nextPaid=paid+amountPaise,settled=nextPaid+waived,status=settled>=Number(invoice.amount_paise)?"paid":settled>0?"partial":"unpaid";
        database.prepare("UPDATE institution_fee_invoices SET status=?,updated_at=? WHERE id=?").run(status,now,invoiceId);
        reconcileInstitutionFeeInstallments(database,institutionId,invoiceId);
        audit(institutionId,req.user.id,"fee_payment_received","payment",paymentId,{invoiceId,amountPaise,method});
        const paymentResult={paymentId,duplicate:false,status,paidPaise:nextPaid};database.exec("COMMIT");return paymentResult;
      };
      database.exec("BEGIN IMMEDIATE");
      let result;
      try { result=insert(); } catch (error) { try { database.exec("ROLLBACK"); } catch {} throw error; }
      res.status(result.duplicate?200:201).json({success:true,...result});
    }catch(error){if(error.status)return fail(res,error.status,error.message);if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This payment key has already been used.");next(error);}
  });

  app.get("/api/institutions/:institutionId/courses/:courseId/assessments", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),courseId=safeText(req.params.courseId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only","student"].includes(member.role))return fail(res,403,"Assessment access is not allowed.");
      if(!hasInstitutionFeature(institutionId,"academics"))return fail(res,403,"Academics is not enabled.","FEATURE_NOT_ENTITLED");
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      if(!course)return fail(res,404,"Course was not found.");
      const studentOnly=member.role==="student";
      const assessments=database.prepare(`
        SELECT a.id,a.course_id AS courseId,a.title,a.exam_date AS examDate,a.total_marks_hundredths AS totalMarksHundredths,
          r.marks_hundredths AS marksHundredths
        FROM institution_assessments a
        LEFT JOIN institution_assessment_results r ON r.assessment_id=a.id ${studentOnly?"AND r.student_user_id=?":""}
        WHERE a.institution_id=? AND a.course_id=? ${studentOnly?"AND EXISTS (SELECT 1 FROM institution_course_enrollments e WHERE e.institution_id=a.institution_id AND e.course_id=a.course_id AND e.student_user_id=? AND e.status='enrolled') ":""}ORDER BY a.exam_date DESC,a.created_at DESC LIMIT 300
      `).all(...(studentOnly?[req.user.id,institutionId,courseId,req.user.id]:[institutionId,courseId]));
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,assessments:assessments.map(a=>({...a,totalMarks:a.totalMarksHundredths/100,marksObtained:a.marksHundredths==null?null:a.marksHundredths/100}))});
    }catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/courses/:courseId/assessments", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics",["institution_admin","reviewer"]))return;
      const courseId=safeText(req.params.courseId,128),title=safeText(req.body?.title,120),examDate=safeText(req.body?.examDate,10),totalMarks=Number(req.body?.totalMarks);
      const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=?").get(courseId,institutionId);
      if(!course||title.length<2||!/^20\d{2}-\d{2}-\d{2}$/.test(examDate)||!Number.isFinite(totalMarks)||totalMarks<=0||totalMarks>100000||Math.round(totalMarks*100)!==totalMarks*100)return fail(res,400,"Enter a valid course, assessment title, date and total marks (up to two decimals).");
      const assessmentId=id(),now=iso(),totalMarksHundredths=Math.round(totalMarks*100);
      database.prepare("INSERT INTO institution_assessments(id,institution_id,course_id,title,exam_date,total_marks_hundredths,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .run(assessmentId,institutionId,courseId,title,examDate,totalMarksHundredths,req.user.id,now,now);
      audit(institutionId,req.user.id,"assessment_created","assessment",assessmentId,{courseId,title,examDate,totalMarksHundredths});
      res.status(201).json({success:true,assessment:{id:assessmentId,title,examDate,totalMarks}});
    }catch(error){next(error);}
  });
  app.put("/api/institutions/:institutionId/assessments/:assessmentId/results/:studentUserId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128);if(!access(req,res,institutionId,"academics",["institution_admin","reviewer"]))return;
      const assessmentId=safeText(req.params.assessmentId,128),studentUserId=safeText(req.params.studentUserId,128),marks=Number(req.body?.marksObtained);
      const assessment=database.prepare("SELECT id,total_marks_hundredths AS totalMarks FROM institution_assessments WHERE id=? AND institution_id=?").get(assessmentId,institutionId);
      const student=database.prepare("SELECT m.id FROM institution_memberships m LEFT JOIN institution_student_profiles p ON p.institution_id=m.institution_id AND p.user_id=m.user_id WHERE m.institution_id=? AND m.user_id=? AND m.role='student' AND m.status='active' AND COALESCE(p.status,'active')='active'").get(institutionId,studentUserId);
      if(!assessment||!student||!Number.isFinite(marks)||marks<0||Math.round(marks*100)!==marks*100||Math.round(marks*100)>Number(assessment.totalMarks))return fail(res,400,"Choose an active student and enter marks within the assessment maximum.");
      const enrollment=database.prepare("SELECT id FROM institution_course_enrollments WHERE institution_id=? AND course_id=(SELECT course_id FROM institution_assessments WHERE id=? AND institution_id=?) AND student_user_id=? AND status='enrolled'").get(institutionId,assessmentId,institutionId,studentUserId);
      if(!enrollment)return fail(res,409,"The student must be actively enrolled in the assessment course before marks can be recorded.");
      const now=iso(),resultId=id(),marksHundredths=Math.round(marks*100);
      database.prepare(`INSERT INTO institution_assessment_results(id,institution_id,assessment_id,student_user_id,marks_hundredths,recorded_by,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(assessment_id,student_user_id) DO UPDATE SET marks_hundredths=excluded.marks_hundredths,recorded_by=excluded.recorded_by,updated_at=excluded.updated_at`)
        .run(resultId,institutionId,assessmentId,studentUserId,marksHundredths,req.user.id,now,now);
      const saved=database.prepare("SELECT id FROM institution_assessment_results WHERE assessment_id=? AND student_user_id=?").get(assessmentId,studentUserId);
      audit(institutionId,req.user.id,"assessment_result_recorded","assessment_result",saved?.id||resultId,{assessmentId,studentUserId,marksHundredths});
      res.json({success:true,marksObtained:marks});
    }catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/operations/audit", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=safeText(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","read_only"].includes(member.role))return fail(res,403,"Institution audit access is not allowed.");
      const events=database.prepare("SELECT action,entity_type AS entityType,entity_id AS entityId,details_json AS details,created_at AS createdAt FROM institution_operations_audit WHERE institution_id=? ORDER BY created_at DESC LIMIT 200").all(institutionId);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,events});
    }catch(error){next(error);}
  });
}
