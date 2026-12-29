import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { registerSmartFill } from "./smartfill.js";
import { extractDocumentText } from "./document-ocr.js";
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { fileTypeFromBuffer } from "file-type";
import { enforceShareRateLimit } from "./share-rate-limit.js";
import { registerInstitutionModules } from "./institution-modules.js";
import { createInstitutionAccessRepository } from "./repositories/institution-access-repository.js";
import { createStudentLifecycleRepository } from "./repositories/student-lifecycle-repository.js";
import { registerInstitutionHR } from "./institution-hr.js";
import { registerInstitutionOperations } from "./institution-operations.js";
import { registerParentPortal } from "./parent-portal.js";
import { registerInstitutionFeeRefunds } from "./institution-fee-refunds.js";
import { registerInstitutionFeeWaivers } from "./institution-fee-waivers.js";
import { registerInstitutionStudentLifecycle } from "./institution-student-lifecycle.js";
import { registerInstitutionStudentInvitations } from "./institution-student-invitations.js";
import { registerInstitutionQueue } from "./institution-queue.js";
import { registerInstitutionTransport } from "./institution-transport.js";
import { registerInstitutionLibrary } from "./institution-library.js";
import { registerInstitutionExaminations } from "./institution-examinations.js";
import { registerInstitutionExamServices } from "./institution-exam-services.js";
import { registerInstitutionGrievances } from "./institution-grievances.js";
import { registerInstitutionCertificates } from "./institution-certificates.js";
import { registerInstitutionFeeGateway } from "./institution-fee-gateway.js";
import { registerInstitutionReports } from "./institution-reports.js";
import { registerInstitutionCalendar } from "./institution-calendar.js";
import { registerInstitutionSchoolPosts } from "./institution-school-posts.js";
import { registerStudentAdmissions } from "./student-admissions.js";
import { registerScholarshipTracker } from "./scholarship-tracker.js";
import { registerSecureIdMonetization } from "./secureid-monetization.js";
import { getInstitutionStorageEntitlement, registerSecureIdEntitlements } from "./secureid-entitlements.js";
import { registerInstitutionPartnership } from "./institution-partnership.js";
import { registerSchoolRegistration } from "./school-registration.js";
import { writeEncryptedDocument, readEncryptedDocument, deleteEncryptedDocument } from "./document-object-storage.js";

const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
const ALLOWED_MIME = new Set(["application/pdf","image/jpeg","image/png","image/webp"]);
const DOCUMENT_OCR_MIME = new Set(["application/pdf","image/jpeg","image/png","image/webp"]);
const documentOcrRateLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: {
    success: false,
    code: "DOCUMENT_OCR_RATE_LIMITED",
    message: "Too many OCR requests. Try again in a few minutes.",
  },
});
const ALLOWED_DOCUMENT_CATEGORIES = new Set(["general","aadhaar","pan","passport","voter_id","driving_licence","student_id","institution_proof"]);
const COLLEGE_REVIEW_CONSENT_VERSION = "college-review-v1";
const COLLEGE_REVIEW_FILE_CONSENT_VERSION = "college-review-file-v1";
const COLLEGE_REVIEW_FILE_ACCESS_MS = 30 * 24 * 60 * 60 * 1000;

function createCryptoKey(isProduction){
  const raw = process.env.DOCUMENT_ENCRYPTION_KEY || "";
  if(!raw && isProduction){
    throw new Error("DOCUMENT_ENCRYPTION_KEY is required in production.");
  }

  if(!raw){
    return crypto.randomBytes(32);
  }

  try{
    const key = Buffer.from(raw,"base64");
    if(key.length !== 32) throw new Error();
    return key;
  }catch{
    throw new Error("DOCUMENT_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
}

export function encryptBuffer(buffer,key){
  const iv=crypto.randomBytes(12);
  const cipher=crypto.createCipheriv("aes-256-gcm",key,iv);
  const ciphertext=Buffer.concat([cipher.update(buffer),cipher.final()]);
  const tag=cipher.getAuthTag();
  return {
    iv:iv.toString("base64"),
    tag:tag.toString("base64"),
    data:ciphertext.toString("base64")
  };
}

export function decryptBuffer(payload,key){
  const iv=Buffer.from(payload.iv,"base64");
  const tag=Buffer.from(payload.tag,"base64");
  const data=Buffer.from(payload.data,"base64");

  const decipher=crypto.createDecipheriv("aes-256-gcm",key,iv);
  decipher.setAuthTag(tag);

  return Buffer.concat([decipher.update(data),decipher.final()]);
}

function safeFilename(name){
  const cleaned=String(name||"document")
    .replace(/[^\w.\- ()]/g,"_")
    .slice(0,180);

  return cleaned || "document";
}

function jsonEncrypt(value,key){
  return encryptBuffer(Buffer.from(JSON.stringify(value),"utf8"),key);
}

function jsonDecrypt(payload,key){
  return JSON.parse(decryptBuffer(payload,key).toString("utf8"));
}

export function registerProductionFeatures({
  app,
  database,
  requireAuth,
  enforceSameOrigin,
  isProduction,
  logEvent,
  ensureSecurityNotification
}){
  const institutionAccessRepository = createInstitutionAccessRepository(database);
  const studentLifecycleRepository = createStudentLifecycleRepository(database);
  // Institution APIs carry private student, academic, hostel and financial records.
  // Apply no-store before registering routes so success and error responses are non-cacheable.
  app.use("/api/institutions", (req,res,next) => {
    res.setHeader("Cache-Control", "private, no-store, max-age=0");
    next();
  });

  const key=createCryptoKey(isProduction);
  registerSmartFill({ app, database, requireAuth, enforceSameOrigin, encryptValue: (value) => jsonEncrypt(value,key), decryptValue: (value) => jsonDecrypt(value,key), assertWalletUnlocked });

  const dataRoot=process.env.DOCUMENT_STORAGE_PATH || (
    isProduction ? "/data/secureid-documents" : path.join(process.cwd(),"data","secureid-documents")
  );

  fs.mkdirSync(dataRoot,{recursive:true});

  /*
   * These tables are intentionally created by migration code here so existing
   * SecureID installations can upgrade without destroying existing data.
   */
  database.exec(`
    CREATE TABLE IF NOT EXISTS admin_document_access_audit (
      id TEXT PRIMARY KEY,
      actor_user_id TEXT,
      actor_email TEXT,
      action TEXT NOT NULL,
      document_id TEXT,
      owner_user_id TEXT,
      outcome TEXT NOT NULL CHECK (outcome IN ('success','denied','not_found','error')),
      request_id TEXT,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_admin_document_audit_created ON admin_document_access_audit(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_admin_document_audit_document ON admin_document_access_audit(document_id, created_at DESC);

    CREATE TABLE IF NOT EXISTS identity_profiles (
      user_id TEXT PRIMARY KEY,
      encrypted_data TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS secure_documents (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      original_name TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      encrypted_path TEXT NOT NULL,
      document_category TEXT NOT NULL DEFAULT 'general',
      created_at INTEGER NOT NULL,
      deleted_at INTEGER
    );

    CREATE INDEX IF NOT EXISTS idx_secure_documents_user
      ON secure_documents(user_id, deleted_at);

    CREATE TABLE IF NOT EXISTS identity_document_checks (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      document_id TEXT NOT NULL,
      document_category TEXT NOT NULL CHECK (document_category IN ('pan','aadhaar')),
      file_integrity_status TEXT NOT NULL CHECK (file_integrity_status IN ('passed','failed')),
      authenticity_status TEXT NOT NULL DEFAULT 'not_verified' CHECK (authenticity_status IN ('not_verified','verified','rejected')),
      checked_at INTEGER NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_identity_document_checks_user
      ON identity_document_checks(user_id, document_id, checked_at);

    CREATE TABLE IF NOT EXISTS college_pilot_requests (
      id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      encrypted_data TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'received',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_college_pilot_requests_user
      ON college_pilot_requests(user_id, created_at);

    -- Memberships are provisioned only by a trusted operator; no public
    -- endpoint may grant institution roles or create memberships.
    CREATE TABLE IF NOT EXISTS institutions (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS institution_memberships (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL,
      user_id TEXT NOT NULL,
      role TEXT NOT NULL CHECK (role IN ('student','reviewer','institution_admin','read_only')),
      status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(institution_id, user_id),
      FOREIGN KEY(institution_id) REFERENCES institutions(id)
    );

    CREATE INDEX IF NOT EXISTS idx_institution_memberships_user
      ON institution_memberships(user_id, status);

    CREATE INDEX IF NOT EXISTS idx_institution_memberships_institution
      ON institution_memberships(institution_id, status);

    -- Additive role grants preserve the existing membership table and its dependants.
    CREATE TABLE IF NOT EXISTS institution_membership_role_grants (
      id TEXT PRIMARY KEY,
      membership_id TEXT NOT NULL REFERENCES institution_memberships(id) ON DELETE CASCADE,
      role TEXT NOT NULL CHECK (role IN ('warden')),
      granted_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      UNIQUE(membership_id, role)
    );
    CREATE TABLE IF NOT EXISTS institution_staff_access (
      membership_id TEXT PRIMARY KEY REFERENCES institution_memberships(id) ON DELETE CASCADE,
      granted_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_membership_role_grants_membership
      ON institution_membership_role_grants(membership_id, role);

    -- Subscription entitlements are independent from membership roles.
    CREATE TABLE IF NOT EXISTS institution_subscriptions (
      institution_id TEXT PRIMARY KEY REFERENCES institutions(id) ON DELETE CASCADE,
      plan_key TEXT NOT NULL DEFAULT 'pilot',
      status TEXT NOT NULL DEFAULT 'pilot' CHECK (status IN ('pilot','active','past_due','suspended','expired')),
      features_json TEXT NOT NULL DEFAULT '[]',
      starts_at TEXT,
      ends_at TEXT,
      updated_by TEXT REFERENCES users(id),
      updated_at TEXT NOT NULL
    );
    -- Existing pilot institutions retain the workflows already in use after migration.
    INSERT OR IGNORE INTO institution_subscriptions
      (institution_id,plan_key,status,features_json,starts_at,updated_at)
    SELECT id,'pilot','pilot','["hostel","scholarship","student_submissions"]',created_at,created_at
    FROM institutions;

    CREATE TABLE IF NOT EXISTS hostel_applications (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      academic_year TEXT NOT NULL,
      stay_type TEXT NOT NULL CHECK (stay_type IN ('new_admission','renewal')),
      room_preference TEXT NOT NULL DEFAULT 'no_preference',
      student_note TEXT,
      consented_at TEXT NOT NULL,
      consent_version TEXT NOT NULL DEFAULT 'hostel-application-v1',
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','needs_correction','approved','rejected','withdrawn')),
      encrypted_review_note TEXT,
      reviewed_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_applications_institution_status ON hostel_applications(institution_id,status,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_hostel_applications_student ON hostel_applications(student_user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS hostel_application_audit (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_application_audit_app ON hostel_application_audit(application_id,created_at DESC);

    CREATE TABLE IF NOT EXISTS hostel_buildings (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      name TEXT NOT NULL,
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(institution_id, name)
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_buildings_institution ON hostel_buildings(institution_id, name);
    CREATE TABLE IF NOT EXISTS hostel_rooms (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      building_id TEXT NOT NULL REFERENCES hostel_buildings(id),
      room_number TEXT NOT NULL,
      room_type TEXT NOT NULL CHECK(room_type IN ('single','shared','dormitory')),
      capacity INTEGER NOT NULL CHECK(capacity BETWEEN 1 AND 12),
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','maintenance')),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(building_id, room_number)
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_rooms_institution ON hostel_rooms(institution_id, status);
    CREATE TABLE IF NOT EXISTS hostel_bed_allocations (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      room_id TEXT NOT NULL REFERENCES hostel_rooms(id),
      academic_year TEXT NOT NULL,
      bed_label TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'allocated' CHECK(status IN ('allocated','released')),
      allocated_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_active_application_allocation
      ON hostel_bed_allocations(application_id) WHERE status='allocated';
    CREATE UNIQUE INDEX IF NOT EXISTS idx_hostel_active_bed_allocation
      ON hostel_bed_allocations(room_id, academic_year, bed_label) WHERE status='allocated';


    CREATE TABLE IF NOT EXISTS institution_review_submissions (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      document_id TEXT NOT NULL,
      purpose TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','needs_correction','approved','rejected','withdrawn')),
      encrypted_review_note TEXT,
      consented_at TEXT NOT NULL,
      consent_version TEXT NOT NULL DEFAULT 'college-review-v1',
      file_access_consented_at TEXT,
      file_access_consent_version TEXT,
      file_access_expires_at TEXT,
      reviewed_by TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_institution_review_institution_status ON institution_review_submissions(institution_id, status, created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_institution_review_student ON institution_review_submissions(student_user_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_review_audit (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES institution_review_submissions(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_institution_review_audit_submission ON institution_review_audit(submission_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_review_document_access_audit (
      id TEXT PRIMARY KEY,
      submission_id TEXT NOT NULL REFERENCES institution_review_submissions(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      document_id TEXT NOT NULL,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      outcome TEXT NOT NULL CHECK(outcome IN ('success','denied','expired','not_found','error')),
      request_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_review_document_access_submission ON institution_review_document_access_audit(submission_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_membership_audit (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      membership_id TEXT NOT NULL REFERENCES institution_memberships(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      target_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_role TEXT,
      to_role TEXT,
      from_status TEXT,
      to_status TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_institution_membership_audit_institution ON institution_membership_audit(institution_id, created_at DESC);
    CREATE TABLE IF NOT EXISTS institution_staff_invitations (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      invited_by TEXT NOT NULL REFERENCES users(id),
      expires_at TEXT NOT NULL,
      accepted_at TEXT,
      revoked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_staff_invitations_email ON institution_staff_invitations(institution_id,email,created_at DESC);
    CREATE UNIQUE INDEX IF NOT EXISTS idx_staff_invitations_one_pending ON institution_staff_invitations(institution_id,email) WHERE accepted_at IS NULL AND revoked_at IS NULL;

  `);

  try { database.exec("ALTER TABLE institution_review_submissions ADD COLUMN consent_version TEXT NOT NULL DEFAULT 'college-review-v1'"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  for (const [column,definition] of [["file_access_consented_at","TEXT"],["file_access_consent_version","TEXT"],["file_access_expires_at","TEXT"]]) {
    const columns=database.prepare("PRAGMA table_info(institution_review_submissions)").all().map(item=>item.name);
    if(!columns.includes(column)) database.exec("ALTER TABLE institution_review_submissions ADD COLUMN "+column+" "+definition);
  }
  try { database.exec("ALTER TABLE hostel_rooms ADD COLUMN manual_occupied_beds INTEGER NOT NULL DEFAULT 0 CHECK (manual_occupied_beds BETWEEN 0 AND 12)"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  database.exec(`
    CREATE TABLE IF NOT EXISTS hostel_room_occupancy_audit (
      id TEXT PRIMARY KEY,
      room_id TEXT NOT NULL REFERENCES hostel_rooms(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      previous_manual_occupied_beds INTEGER NOT NULL,
      new_manual_occupied_beds INTEGER NOT NULL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_room_occupancy_audit_room ON hostel_room_occupancy_audit(room_id, created_at DESC);
  `);
  try { database.exec("ALTER TABLE hostel_applications ADD COLUMN consented_at TEXT NOT NULL DEFAULT ''"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  try { database.exec("ALTER TABLE hostel_applications ADD COLUMN consent_version TEXT NOT NULL DEFAULT 'hostel-application-v1'"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  try { database.exec("ALTER TABLE secure_documents ADD COLUMN document_category TEXT NOT NULL DEFAULT 'general'"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  try { database.exec("ALTER TABLE secure_documents ADD COLUMN expiry_date TEXT"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }

  const upload=multer({
    storage:multer.memoryStorage(),
    limits:{
      fileSize:MAX_DOCUMENT_BYTES,
      files:5
    },
    fileFilter:(req,file,cb)=>{
      if(ALLOWED_MIME.has(file.mimetype)) return cb(null,true);
      cb(new Error("Only PDF, JPEG, PNG and WebP documents are allowed."));
    }
  });

  function requireMfaProduction(req,res,next){
    if(!req.user?.mfaVerified){
      return res.status(403).json({success:false,message:"MFA verification is required for this action."});
    }
    next();
  }

  function getWalletState(userId){
    const row=database.prepare(`
      SELECT risk,locked,
        share_name,share_age,share_date_of_birth,share_address,
        share_email,share_phone,share_identity_id,share_college,
        share_student_id,share_government_id,share_verification_status
      FROM wallet_settings WHERE user_id=?
    `).get(userId);
    return {
      risk:Number(row?.risk || 0),
      locked:Boolean(row?.locked),
      shareData:{
        name:Boolean(row?.share_name), age:Boolean(row?.share_age), dateOfBirth:Boolean(row?.share_date_of_birth),
        address:Boolean(row?.share_address), email:Boolean(row?.share_email), phone:Boolean(row?.share_phone),
        identityId:Boolean(row?.share_identity_id), college:Boolean(row?.share_college), studentId:Boolean(row?.share_student_id),
        governmentId:Boolean(row?.share_government_id), verificationStatus:Boolean(row?.share_verification_status)
      }
    };
  }

  function assertWalletUnlocked(userId){
    const row=database.prepare(
      "SELECT locked FROM wallet_settings WHERE user_id = ?"
    ).get(userId);

    if(row?.locked){
      const error=new Error("Wallet is locked.");
      error.statusCode=423;
      throw error;
    }
  }

  /*
   * IDENTITY PROFILE
   * All 11 fields are stored server-side.
   * Sensitive values are encrypted before entering SQLite.
   */
  /*
   * Government verification integration readiness.
   * This endpoint reports configuration only; it never claims a document was
   * checked by a government source. Approval flags must be explicitly enabled
   * only after the relevant provider has authorized SecureID.
   */
  app.get("/api/identity/government-verification/readiness",requireAuth,requireMfaProduction,(req,res)=>{
    const panConfigured = Boolean(
      process.env.PAN_VERIFICATION_ENDPOINT &&
      process.env.PAN_VERIFICATION_CLIENT_ID &&
      process.env.PAN_VERIFICATION_CLIENT_SECRET
    );
    const aadhaarConfigured = Boolean(
      process.env.AADHAAR_AUTH_ENDPOINT &&
      process.env.AADHAAR_AUTH_CLIENT_ID &&
      process.env.AADHAAR_AUTH_CLIENT_SECRET
    );
    // An approval flag alone is not evidence of a usable approved integration.
    // Report approval only when the required provider configuration is also present.
    const panApproved = panConfigured && process.env.PAN_VERIFICATION_APPROVED === "true";
    const aadhaarApproved = aadhaarConfigured && process.env.AADHAAR_AUTH_APPROVED === "true";
    res.setHeader("Cache-Control","private, no-store");
    res.json({
      success:true,
      officialVerificationConnected:false,
      pan:{configured:panConfigured,approved:panApproved,live:false},
      aadhaar:{configured:aadhaarConfigured,approved:aadhaarApproved,live:false},
      message:"Readiness only. No government verification request has been performed."
    });
  });

  app.get("/api/identity/verification-status",requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      const profileRow=database.prepare("SELECT encrypted_data,updated_at FROM identity_profiles WHERE user_id=?").get(req.user.id);
      const proofs=database.prepare("SELECT document_category,created_at FROM secure_documents WHERE user_id=? AND document_category IN ('student_id','institution_proof') AND deleted_at IS NULL ORDER BY created_at DESC").all(req.user.id);
      const hasStudent=proofs.some(x=>x.document_category==="student_id");
      const hasInstitution=proofs.some(x=>x.document_category==="institution_proof");
      // Verification status is derived from submitted proofs, never from user-editable profile text.
      const status=hasStudent && hasInstitution ? "Pending review" : (hasStudent || hasInstitution ? "Partially submitted" : "Not submitted");
      res.json({success:true,status,proofs:{studentId:hasStudent,institution:hasInstitution},updatedAt:profileRow?.updated_at||null});
    }catch(error){next(error);}
  });

  app.get("/api/identity/profile",requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      const row=database.prepare(
        "SELECT encrypted_data,updated_at FROM identity_profiles WHERE user_id = ?"
      ).get(req.user.id);

      if(!row){
        return res.json({
          success:true,
          profile:{},
          updatedAt:null
        });
      }

      const profile=jsonDecrypt(JSON.parse(row.encrypted_data),key);
      const contextLabel=String(req.body?.contextLabel || "").trim().slice(0,160);

      res.json({
        success:true,
        profile,
        updatedAt:row.updated_at
      });
    }catch(error){
      next(error);
    }
  });

  app.put(
    "/api/identity/profile",
    enforceSameOrigin,
    requireAuth,
    requireMfaProduction,
    upload.none(),
    (req,res,next)=>{
      try{
        assertWalletUnlocked(req.user.id);

        const allowed=[
          "name",
          "age",
          "dateOfBirth",
          "address",
          "email",
          "phone",
          "identityId",
          "college",
          "studentId",
          "governmentId",
          "fatherName",
          "motherName",
          "guardianName",
          "guardianRelationship",
          "spouseName",
          "emergencyContactName",
          "emergencyContactRelationship",
          "emergencyContactPhone",
          "nationality",
          "placeOfBirth"
        ];

        const profile={};

        for(const field of allowed){
          const value=String(req.body?.[field] ?? "").trim();

          if(value.length>500){
            return res.status(400).json({
              success:false,
              message:`${field} is too long.`
            });
          }

          profile[field]=value;
        }

        const encrypted=jsonEncrypt(profile,key);
        const now=Date.now();

        database.prepare(`
          INSERT INTO identity_profiles
            (user_id,encrypted_data,created_at,updated_at)
          VALUES
            (?,?,?,?)
          ON CONFLICT(user_id) DO UPDATE SET
            encrypted_data=excluded.encrypted_data,
            updated_at=excluded.updated_at
        `).run(
          req.user.id,
          JSON.stringify(encrypted),
          now,
          now
        );

        logEvent(req.user.id,"IDENTITY_PROFILE_UPDATED",req);

        res.json({
          success:true,
          profile,
          updatedAt:now
        });
      }catch(error){
        next(error);
      }
    }
  );

  /*
   * DOCUMENT LIST
   * Metadata only. The encrypted file itself never leaves the server
   * except through the authenticated download endpoint.
   */
  app.get("/api/documents",requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      const documents=database.prepare(`
        SELECT
          id,
          original_name AS name,
          mime_type AS mimeType,
          size_bytes AS sizeBytes,
          document_category AS category,
          expiry_date AS expiryDate,
          created_at AS createdAt,
          (
            SELECT json_object(
              'id', c.id,
              'fileIntegrityStatus', c.file_integrity_status,
              'authenticityStatus', c.authenticity_status,
              'checkedAt', c.checked_at,
              'message', CASE
                WHEN c.file_integrity_status='passed'
                  THEN 'File integrity and file-type checks passed. Document authenticity is NOT verified.'
                ELSE 'File integrity checks failed. Document authenticity is NOT verified.'
              END
            )
            FROM identity_document_checks c
            WHERE c.document_id=secure_documents.id AND c.user_id=secure_documents.user_id
            ORDER BY c.checked_at DESC LIMIT 1
          ) AS verificationCheck
        FROM secure_documents
        WHERE user_id = ?
          AND deleted_at IS NULL
        ORDER BY created_at DESC
      `).all(req.user.id).map(document=>({
        ...document,
        verificationCheck: document.verificationCheck ? JSON.parse(document.verificationCheck) : null
      }));

      res.json({
        success:true,
        documents
      });
    }catch(error){
      next(error);
    }
  });

  /*
   * DOCUMENT METADATA UPDATE
   * Optional expiry date only; document bytes remain encrypted and unchanged.
   */
  app.put("/api/documents/:id/metadata",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      assertWalletUnlocked(req.user.id);
      const raw=req.body?.expiryDate;
      let expiryDate=null;
      if(raw!==undefined && raw!==null && raw!==""){
        if(typeof raw!=="string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw)){
          return res.status(400).json({success:false,message:"Enter the expiry date as YYYY-MM-DD."});
        }
        const parsed=new Date(raw+"T00:00:00.000Z");
        if(Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0,10)!==raw){
          return res.status(400).json({success:false,message:"Choose a valid calendar date."});
        }
        expiryDate=raw;
      }

      const result=database.prepare(
        "UPDATE secure_documents SET expiry_date=? WHERE id=? AND user_id=? AND deleted_at IS NULL"
      ).run(expiryDate,String(req.params.id||""),req.user.id);
      if(result.changes===0){
        return res.status(404).json({success:false,message:"Document not found."});
      }
      logEvent(req.user.id,"DOCUMENT_EXPIRY_UPDATED",req,{hasExpiryDate:Boolean(expiryDate)});
      res.json({success:true,expiryDate});
    }catch(error){next(error);}
  });

  /*
   * PAN / AADHAAR DOCUMENT CHECK
   * This re-checks encrypted-file integrity only. It deliberately cannot
   * determine whether a PAN/Aadhaar was issued by a government authority.
   */
  app.post("/api/documents/:id/verify",enforceSameOrigin,requireAuth,requireMfaProduction,async (req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    try{
      assertWalletUnlocked(req.user.id);
      const id=String(req.params.id || "");
      const row=database.prepare(`
        SELECT id, original_name, mime_type, size_bytes, encrypted_path, document_category
        FROM secure_documents
        WHERE id=? AND user_id=? AND deleted_at IS NULL
      `).get(id,req.user.id);
      if(!row) return res.status(404).json({success:false,message:"Document not found."});
      if(!["pan","aadhaar"].includes(row.document_category)){
        return res.status(400).json({success:false,message:"Only PAN and Aadhaar documents can use this check."});
      }

      let fileIntegrityStatus="failed";
      let checkMessage="The stored file could not pass integrity checks. Upload a clear, supported PDF or image again.";
      try{
        const payload=JSON.parse(await readEncryptedDocument(row.encrypted_path));
        const buffer=decryptBuffer(payload,key);
        if(buffer.length===Number(row.size_bytes) && ALLOWED_MIME.has(row.mime_type)){
          // Verify the file signature against the stored MIME, not the filename.
          const actual = await fileTypeFromBuffer(buffer);
          const passed = Boolean(actual && actual.mime === row.mime_type && ALLOWED_MIME.has(actual.mime));
          const status = passed ? "passed" : "failed";
          const message = passed
            ? "File integrity and file-type checks passed. Document authenticity is NOT verified."
            : "The file content does not match its stored file type. Document authenticity is NOT verified.";
          const checkId = crypto.randomUUID();
          const now = Date.now();
          database.prepare("INSERT INTO identity_document_checks (id,user_id,document_id,document_category,file_integrity_status,authenticity_status,checked_at) VALUES (?,?,?,?,?,'not_verified',?)")
            .run(checkId, req.user.id, row.id, row.document_category, status, now);
          logEvent(req.user.id, "IDENTITY_DOCUMENT_CHECKED", req, { documentCategory: row.document_category, fileIntegrityStatus: status, authenticityVerified: false });
          return res.json({ success: true, check: { id: checkId, documentId: row.id, category: row.document_category, fileIntegrityStatus: status, authenticityStatus: "not_verified", checkedAt: now, message } });
        }
      }catch{}
      const checkId=crypto.randomUUID();
      const now=Date.now();
      database.prepare("INSERT INTO identity_document_checks (id,user_id,document_id,document_category,file_integrity_status,authenticity_status,checked_at) VALUES (?,?,?,?,?,'not_verified',?)")
        .run(checkId,req.user.id,row.id,row.document_category,fileIntegrityStatus,now);
      logEvent(req.user.id,"IDENTITY_DOCUMENT_CHECKED",req,{documentCategory:row.document_category,fileIntegrityStatus,authenticityVerified:false});
      res.json({success:true,check:{id:checkId,documentId:row.id,category:row.document_category,fileIntegrityStatus,authenticityStatus:"not_verified",checkedAt:now,message:checkMessage}});
    }catch(error){next(error);}
  });

  /*
   * PRIVATE DOCUMENT OCR
   * Only the authenticated owner's stored image is decrypted for a short-lived
   * server-side OCR pass. The OCR helper removes its plaintext temporary files.
   * Extracted text is returned only for review and is never persisted here.
   */
  app.post(
    "/api/documents/:id/ocr",
    documentOcrRateLimit,
    enforceSameOrigin,
    requireAuth,
    requireMfaProduction,
    async (req,res,next) => {
      res.setHeader("Cache-Control","private, no-store, max-age=0");
      res.setHeader("Pragma","no-cache");
      try {
        assertWalletUnlocked(req.user.id);
        const row = database.prepare(`
          SELECT id,mime_type,size_bytes,encrypted_path
          FROM secure_documents
          WHERE id=? AND user_id=? AND deleted_at IS NULL
        `).get(String(req.params.id || ""), req.user.id);

        if (!row) {
          return res.status(404).json({success:false,message:"Document not found."});
        }
        if (!DOCUMENT_OCR_MIME.has(row.mime_type)) {
          return res.status(415).json({
            success:false,
            code:"OCR_UNSUPPORTED_MEDIA",
            message:"SecureID OCR supports PDF, JPEG, PNG and WebP files.",
          });
        }
        let encryptedText;
        try { encryptedText = await readEncryptedDocument(row.encrypted_path); }
        catch (error) {
          if (error?.code === "DOCUMENT_STORAGE_NOT_FOUND") return res.status(404).json({success:false,message:"Document storage object is unavailable."});
          throw error;
        }
        const encrypted = JSON.parse(encryptedText);
        const plaintext = decryptBuffer(encrypted,key);
        if (
          plaintext.length !== Number(row.size_bytes) ||
          plaintext.length === 0 ||
          plaintext.length > MAX_DOCUMENT_BYTES
        ) {
          return res.status(422).json({
            success:false,
            code:"OCR_DOCUMENT_INTEGRITY_FAILED",
            message:"The stored image failed its size and integrity checks.",
          });
        }

        const detected = await fileTypeFromBuffer(plaintext);
        if (!detected || detected.mime !== row.mime_type || !DOCUMENT_OCR_MIME.has(detected.mime)) {
          return res.status(422).json({
            success:false,
            code:"OCR_DOCUMENT_TYPE_MISMATCH",
            message:"The stored image content does not match its recorded image type.",
          });
        }

        const extraction = await extractDocumentText(plaintext,row.mime_type);
        logEvent(req.user.id,"DOCUMENT_OCR_PROCESSED",req,{
          mimeType:row.mime_type,
          characterCount:extraction.text.length,
          pagesProcessed:extraction.pagesProcessed,
          method:extraction.method
        });
        return res.json({
          success:true,
          documentId:row.id,
          text:extraction.text,
          language:"eng+hin",
          pagesProcessed:extraction.pagesProcessed,
          pagesTotal:extraction.pagesTotal,
          pageLimit:extraction.pageLimit,
          truncated:extraction.truncated,
          method:extraction.method,
          persisted:false,
          authenticityStatus:"not_verified",
          message:"Extracted text is temporary, may contain mistakes and is not proof of identity.",
        });
      } catch(error) {
        if (error?.code === "OCR_UNSUPPORTED_MEDIA") {
          return res.status(415).json({success:false,code:error.code,message:error.message});
        }
        if (error?.code === "OCR_TIMEOUT") {
          return res.status(504).json({success:false,code:error.code,message:error.message});
        }
        if (error?.code === "OCR_ENGINE_UNAVAILABLE") {
          return res.status(503).json({success:false,code:error.code,message:"SecureID OCR is temporarily unavailable on this server."});
        }
        if (error?.code?.startsWith("OCR_")) {
          return res.status(422).json({success:false,code:error.code,message:error.message});
        }
        return next(error);
      }
    }
  );

  /*
   * DOCUMENT UPLOAD
   */
  app.post(
    "/api/documents",
    enforceSameOrigin,
    requireAuth,
    requireMfaProduction,
    (req,res,next)=>{
      assertWalletUnlocked(req.user.id);
      upload.array("documents",5)(req,res,(error)=>{
        if(error){
          if(error instanceof multer.MulterError){
            if(error.code==="LIMIT_FILE_SIZE"){
              return res.status(413).json({
                success:false,
                message:"Each document must be 10 MB or smaller."
              });
            }

            return res.status(400).json({
              success:false,
              message:error.message
            });
          }

          return res.status(400).json({
            success:false,
            message:error.message || "Document upload failed."
          });
        }

        next();
      });
    },
    async (req,res,next)=>{
      try{
        const files=req.files || [];
        const category=String(req.body?.category || "general").trim();

        if(!ALLOWED_DOCUMENT_CATEGORIES.has(category)){
          return res.status(400).json({success:false,message:"Choose a valid document category."});
        }

        if(files.length===0){
          return res.status(400).json({
            success:false,
            message:"Select at least one document."
          });
        }

        const saved=[];
        const createdPaths=[];

        const insert=database.prepare(`
          INSERT INTO secure_documents
          (id,user_id,original_name,mime_type,size_bytes,encrypted_path,document_category,created_at)
          VALUES (?,?,?,?,?,?,?,?)
        `);

        // Validate the entire batch before writing any file or database row.
        for(const file of files){
          if(!ALLOWED_MIME.has(file.mimetype)){
            return res.status(400).json({
              success:false,
              message:"Unsupported document type."
            });
          }

          const detected=await fileTypeFromBuffer(file.buffer);
          if(!detected || !ALLOWED_MIME.has(detected.mime) || detected.mime !== file.mimetype){
            return res.status(400).json({
              success:false,
              message:"File content does not match its declared type."
            });
          }
        }

        // Keep a multi-file upload all-or-nothing if storage or SQLite fails.
        database.exec("BEGIN IMMEDIATE");
        try{
          const storageEntitlement=getInstitutionStorageEntitlement(database,req.user.id);
          const incomingBytes=files.reduce((total,file)=>total+Number(file.size||0),0);
          if(storageEntitlement.quotaBytes!==null && storageEntitlement.usedBytes+incomingBytes>storageEntitlement.quotaBytes){
            database.exec("ROLLBACK");
            return res.status(413).json({
              success:false,
              code:"STORAGE_QUOTA_EXCEEDED",
              message:"This institution's SecureID storage quota would be exceeded. Remove unused documents or ask the institution administrator to review its plan.",
              storage:{usedBytes:storageEntitlement.usedBytes,quotaBytes:storageEntitlement.quotaBytes,requestedBytes:incomingBytes}
            });
          }
          for(const file of files){
            const id=crypto.randomUUID();
            const encrypted=encryptBuffer(file.buffer,key);
            const absolute=path.join(dataRoot,`${id}.json`);

            // Track the path before writing so cleanup also covers a partial write failure.
            createdPaths.push(absolute);
            await writeEncryptedDocument(absolute,JSON.stringify(encrypted));

            const now=Date.now();
            insert.run(
              id,
              req.user.id,
              safeFilename(file.originalname),
              file.mimetype,
              file.size,
              absolute,
              category,
              now
            );

            saved.push({
              id,
              name:safeFilename(file.originalname),
              mimeType:file.mimetype,
              sizeBytes:file.size,
              category,
              createdAt:now
            });
          }
          database.exec("COMMIT");
        }catch(error){
          try{ database.exec("ROLLBACK"); }catch{}
          for(const filename of createdPaths){
            try{ await deleteEncryptedDocument(filename); }catch{}
          }
          throw error;
        }

        for(const document of saved){
          logEvent(req.user.id,"DOCUMENT_UPLOADED",req);
        }

        res.status(201).json({
          success:true,
          documents:saved
        });
      }catch(error){
        next(error);
      }
    }
  );

  /* IDENTITY PROOF DOCUMENTS */
  app.post("/api/identity/proof",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    assertWalletUnlocked(req.user.id);
    upload.single("document")(req,res,async(error)=>{
      if(error){
        if(error instanceof multer.MulterError && error.code==="LIMIT_FILE_SIZE") return res.status(413).json({success:false,message:"Each document must be 10 MB or smaller."});
        return res.status(400).json({success:false,message:error.message || "Proof upload failed."});
      }
      try{
        const category=String(req.body?.category || "").trim();
        if(!["student_id","institution_proof"].includes(category)) return res.status(400).json({success:false,message:"Invalid identity proof category."});
        if(!req.file) return res.status(400).json({success:false,message:"Select a PDF or image first."});
        const detected=await fileTypeFromBuffer(req.file.buffer);
        if(!detected || !ALLOWED_MIME.has(detected.mime) || detected.mime !== req.file.mimetype) return res.status(400).json({success:false,message:"File content does not match its declared type."});
        const id=crypto.randomUUID();
        const encrypted=encryptBuffer(req.file.buffer,key);
        const absolute=path.join(dataRoot,id+".json");
        const now=Date.now();
        // Keep the previous proof active unless both the new file and DB transaction succeed.
        const insertProof=database.prepare("INSERT INTO secure_documents (id,user_id,original_name,mime_type,size_bytes,encrypted_path,document_category,created_at) VALUES (?,?,?,?,?,?,?,?)");
        let fileCreated=false;
        let previous=[];
        try {
          database.exec("BEGIN IMMEDIATE");
          previous=database.prepare("SELECT id,encrypted_path,size_bytes FROM secure_documents WHERE user_id=? AND document_category=? AND deleted_at IS NULL").all(req.user.id,category);
          const storageEntitlement=getInstitutionStorageEntitlement(database,req.user.id);
          const replacedBytes=previous.reduce((total,row)=>total+Number(row.size_bytes||0),0);
          const projectedBytes=storageEntitlement.usedBytes-replacedBytes+Number(req.file.size||0);
          if(storageEntitlement.quotaBytes!==null && projectedBytes>storageEntitlement.quotaBytes){
            database.exec("ROLLBACK");
            return res.status(413).json({
              success:false,
              code:"STORAGE_QUOTA_EXCEEDED",
              message:"This institution's SecureID storage quota would be exceeded. Remove unused documents or ask the institution administrator to review its plan.",
              storage:{usedBytes:storageEntitlement.usedBytes-replacedBytes,quotaBytes:storageEntitlement.quotaBytes,requestedBytes:Number(req.file.size||0)}
            });
          }
          // Mark for cleanup before writing so partial writes are removed on failure.
          fileCreated=true;
          await writeEncryptedDocument(absolute,JSON.stringify(encrypted));
          database.prepare("UPDATE secure_documents SET deleted_at=? WHERE user_id=? AND document_category=? AND deleted_at IS NULL").run(now,req.user.id,category);
          insertProof.run(id,req.user.id,safeFilename(req.file.originalname),req.file.mimetype,req.file.size,absolute,category,now);
          database.exec("COMMIT");
        } catch(error) {
          try { database.exec("ROLLBACK"); } catch {}
          if(fileCreated) { try { await deleteEncryptedDocument(absolute); } catch {} }
          throw error;
        }
        // Remove superseded encrypted files only after the DB commit succeeds.
        for(const old of previous){
          database.prepare("DELETE FROM smartfill_document_data WHERE user_id=? AND document_id=?").run(req.user.id,old.id);
          try{ await deleteEncryptedDocument(old.encrypted_path); }catch{}
        }
        logEvent(req.user.id,category==="student_id"?"STUDENT_ID_PROOF_UPDATED":"INSTITUTION_PROOF_UPDATED",req);
        res.status(201).json({success:true,document:{id,name:safeFilename(req.file.originalname),mimeType:req.file.mimetype,sizeBytes:req.file.size,category,createdAt:now}});
      }catch(error){ next(error); }
    });
  });

  /*
   * DOCUMENT DOWNLOAD
   * Ownership is checked before decryption.
   */
  app.get("/api/documents/:id",requireAuth,requireMfaProduction,async (req,res,next)=>{
    try{
      const row=database.prepare(`
        SELECT
          id,
          original_name,
          mime_type,
          encrypted_path
        FROM secure_documents
        WHERE id = ?
          AND user_id = ?
          AND deleted_at IS NULL
      `).get(req.params.id,req.user.id);

      if(!row){
        return res.status(404).json({
          success:false,
          message:"Document not found."
        });
      }

      let encryptedText;
      try { encryptedText = await readEncryptedDocument(row.encrypted_path); }
      catch (error) {
        if (error?.code === "DOCUMENT_STORAGE_NOT_FOUND") return res.status(404).json({success:false,message:"Document storage object is unavailable."});
        throw error;
      }
      const encrypted=JSON.parse(encryptedText);

      const plaintext=decryptBuffer(encrypted,key);

      // Share-purpose metadata is not part of a normal document record.

      res.setHeader("Content-Type",row.mime_type);
      res.setHeader(
        "Content-Disposition",
        `attachment; filename="${safeFilename(row.original_name)}"`
      );
      res.setHeader("Cache-Control","private, no-store");
      res.setHeader("X-Content-Type-Options","nosniff");

      logEvent(req.user.id,"DOCUMENT_ACCESSED",req);

      res.send(plaintext);
    }catch(error){
      next(error);
    }
  });


  /*
   * OWNER DOCUMENT VAULT
   * Owner-only cross-user access. Every listing/download attempt is audited.
   * Documents remain encrypted at rest; no public storage URLs are exposed.
   */
  function recordAdminDocumentAudit(req,{action,documentId=null,ownerUserId=null,outcome}) {
    database.prepare(`
      INSERT INTO admin_document_access_audit
      (id,actor_user_id,actor_email,action,document_id,owner_user_id,outcome,request_id,created_at)
      VALUES (?,?,?,?,?,?,?,?,?)
    `).run(
      crypto.randomUUID(),
      req.user?.id || null,
      String(req.user?.email || "").slice(0,320) || null,
      action,
      documentId,
      ownerUserId,
      outcome,
      String(req.get("X-Request-Id") || "").slice(0,100) || null,
      Date.now()
    );
  }

  function requireOwnerDocumentAccess(req,res,next) {
    if(req.user?.role !== "owner") {
      try { recordAdminDocumentAudit(req,{action:req.params?.id ? "document_download" : "document_list",documentId:req.params?.id || null,outcome:"denied"}); } catch {}
      return res.status(403).json({success:false,code:"OWNER_REQUIRED",message:"Owner permissions are required."});
    }
    if(!req.user?.mfaVerified) {
      try { recordAdminDocumentAudit(req,{action:req.params?.id ? "document_download" : "document_list",documentId:req.params?.id || null,outcome:"denied"}); } catch {}
      return res.status(403).json({success:false,code:"MFA_REQUIRED",message:"MFA verification is required for Admin document access."});
    }
    next();
  }

  app.get("/api/admin/documents",requireAuth,requireOwnerDocumentAccess,(req,res,next)=>{
    try {
      const limit=Math.max(1,Math.min(100,Number.parseInt(req.query.limit,10)||50));
      const offset=Math.max(0,Math.min(100000,Number.parseInt(req.query.offset,10)||0));
      const search=String(req.query.search||"").trim().slice(0,160);
      const category=String(req.query.category||"").trim().slice(0,40);
      const filters=["d.deleted_at IS NULL"];
      const params=[];
      if(search) {
        filters.push("(instr(lower(u.email), lower(?)) > 0 OR instr(lower(d.original_name), lower(?)) > 0 OR d.id = ?)");
        params.push(search,search,search);
      }
      if(category && ALLOWED_DOCUMENT_CATEGORIES.has(category)) {
        filters.push("d.document_category = ?");
        params.push(category);
      }
      const where=filters.join(" AND ");
      const total=Number(database.prepare(`SELECT COUNT(*) AS total FROM secure_documents d JOIN users u ON u.id=d.user_id WHERE ${where}`).get(...params).total||0);
      const documents=database.prepare(`
        SELECT d.id,d.user_id AS ownerUserId,u.email AS ownerEmail,
          d.original_name AS name,d.mime_type AS mimeType,d.size_bytes AS sizeBytes,
          d.document_category AS category,d.created_at AS createdAt
        FROM secure_documents d JOIN users u ON u.id=d.user_id
        WHERE ${where}
        ORDER BY d.created_at DESC,d.id ASC LIMIT ? OFFSET ?
      `).all(...params,limit,offset);
      recordAdminDocumentAudit(req,{action:"document_list",outcome:"success"});
      res.setHeader("Cache-Control","no-store");
      res.json({success:true,documents,total,limit,offset});
    } catch(error) {
      try { recordAdminDocumentAudit(req,{action:"document_list",outcome:"error"}); } catch {}
      next(error);
    }
  });

  app.get("/api/admin/documents/:id/download",requireAuth,requireOwnerDocumentAccess,async (req,res,next)=>{
    try {
      const row=database.prepare(`
        SELECT id,user_id,original_name,mime_type,encrypted_path
        FROM secure_documents WHERE id=? AND deleted_at IS NULL LIMIT 1
      `).get(req.params.id);
      if(!row) {
        recordAdminDocumentAudit(req,{action:"document_download",documentId:String(req.params.id||"").slice(0,100),outcome:"not_found"});
        return res.status(404).json({success:false,message:"Document not found."});
      }
      let encryptedText;
      try { encryptedText = await readEncryptedDocument(row.encrypted_path); }
      catch (error) {
        if (error?.code === "DOCUMENT_STORAGE_NOT_FOUND") {
          recordAdminDocumentAudit(req,{action:"document_download",documentId:row.id,ownerUserId:row.user_id,outcome:"not_found"});
          return res.status(404).json({success:false,message:"Document storage object is unavailable."});
        }
        throw error;
      }
      const encrypted=JSON.parse(encryptedText);
      const plaintext=decryptBuffer(encrypted,key);
      recordAdminDocumentAudit(req,{action:"document_download",documentId:row.id,ownerUserId:row.user_id,outcome:"success"});
      res.setHeader("Content-Type",row.mime_type);
      res.setHeader("Content-Disposition",`attachment; filename="${safeFilename(row.original_name)}"`);
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Pragma","no-cache");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Referrer-Policy","no-referrer");
      res.send(plaintext);
    } catch(error) {
      try { recordAdminDocumentAudit(req,{action:"document_download",documentId:String(req.params.id||"").slice(0,100),outcome:"error"}); } catch {}
      next(error);
    }
  });

  app.get("/api/admin/document-access-audit",requireAuth,requireOwnerDocumentAccess,(req,res,next)=>{
    try {
      const limit=Math.max(1,Math.min(100,Number.parseInt(req.query.limit,10)||50));
      const events=database.prepare(`
        SELECT id,actor_user_id AS actorUserId,actor_email AS actorEmail,action,
          document_id AS documentId,owner_user_id AS ownerUserId,outcome,
          request_id AS requestId,created_at AS createdAt
        FROM admin_document_access_audit ORDER BY created_at DESC LIMIT ?
      `).all(limit);
      res.setHeader("Cache-Control","no-store");
      res.json({success:true,events});
    } catch(error) { next(error); }
  });

  /*
   * DOCUMENT DELETE
   * Soft-delete DB row first, then physically remove encrypted object.
   */
  app.delete(
    "/api/documents/:id",
    enforceSameOrigin,
    requireAuth,
    requireMfaProduction,
    async (req,res,next)=>{
      try{
        assertWalletUnlocked(req.user.id);

        const row=database.prepare(`
          SELECT encrypted_path
          FROM secure_documents
          WHERE id = ?
            AND user_id = ?
            AND deleted_at IS NULL
        `).get(req.params.id,req.user.id);

        if(!row){
          return res.status(404).json({
            success:false,
            message:"Document not found."
          });
        }

        const now=Date.now();

        database.prepare(`
          UPDATE secure_documents
          SET deleted_at = ?
          WHERE id = ?
            AND user_id = ?
        `).run(now,req.params.id,req.user.id);
        // Remove encrypted OCR-derived fields when the source Vault document is deleted.
        database.prepare("DELETE FROM smartfill_document_data WHERE user_id=? AND document_id=?")
          .run(req.user.id,req.params.id);

        const affectedReviews = database.prepare(`
          SELECT id, institution_id AS institutionId, status
          FROM institution_review_submissions
          WHERE document_id = ? AND student_user_id = ? AND status IN ('submitted','needs_correction')
        `).all(req.params.id, req.user.id);
        const reviewUpdatedAt = new Date().toISOString();
        for (const review of affectedReviews) {
          database.prepare("UPDATE institution_review_submissions SET status='withdrawn',updated_at=? WHERE id=?")
            .run(reviewUpdatedAt, review.id);
          addInstitutionReviewAudit(review.id, review.institutionId, req.user.id, "document_deleted_withdrawal", review.status, "withdrawn");
        }

        try{
          await deleteEncryptedDocument(row.encrypted_path);
        }catch{}

        logEvent(req.user.id,"DOCUMENT_DELETED",req);

        res.json({success:true});
      }catch(error){
        next(error);
      }
    }
  );


  /* DOCUMENT SHARING */
  app.post("/api/document-share",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      enforceShareRateLimit(database,req,req.user.id);
      assertWalletUnlocked(req.user.id);
      const documentId=String(req.body?.documentId || "").trim();
      const reasonText=String(req.body?.reasonText || "").trim();
      const share_reason=String(req.body?.share_reason || "").trim().replace(/\s+/g," ");
      if(share_reason.length>160) return res.status(400).json({success:false,message:"Sharing purpose must be 160 characters or fewer."});
      const row=database.prepare("SELECT id,original_name,mime_type FROM secure_documents WHERE id=? AND user_id=? AND deleted_at IS NULL").get(documentId,req.user.id);
      if(!row) return res.status(404).json({success:false,message:"Document not found."});
      const now=Date.now();
      const expiresAt=new Date(now+SHARE_TTL_MS);
      const token=crypto.randomBytes(32).toString("base64url");
      const tokenHash=crypto.createHash("sha256").update(token,"utf8").digest("hex");
      database.prepare("INSERT INTO secure_document_shares (user_id,document_id,token_hash,created_at,expires_at,share_reason) VALUES (?,?,?,?,?,?)").run(req.user.id,row.id,tokenHash,new Date(now).toISOString(),expiresAt.toISOString(),share_reason || null);
      logEvent(req.user.id,"DOCUMENT_SHARED",req);
      if(typeof ensureSecurityNotification==="function") ensureSecurityNotification(req.user.id,"DOCUMENT_SHARE_CREATED","Document shared","A secure document share was created. Review Share management to check its purpose and expiry.");
      // Share tokens are bearer credentials: never allow browsers or intermediaries to cache responses containing them.
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Pragma","no-cache");
      res.json({success:true,shareToken:token,shareExpiresAt:expiresAt.toISOString(),share_reason:share_reason || "",document:{id:row.id,name:row.original_name,mimeType:row.mime_type}});
    }catch(error){ next(error); }
  });

  app.post("/api/document-share/revoke",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Pragma","no-cache");
    try{
      assertWalletUnlocked(req.user.id);
      const token=String(req.body?.shareToken || "").trim();
      const tokenHash=crypto.createHash("sha256").update(token,"utf8").digest("hex");
      const result=database.prepare("UPDATE secure_document_shares SET revoked_at=? WHERE token_hash=? AND user_id=? AND revoked_at IS NULL").run(new Date().toISOString(),tokenHash,req.user.id);
      if(!result.changes) return res.status(404).json({success:false,message:"Document share not found."});
      logEvent(req.user.id,"DOCUMENT_SHARE_REVOKED",req);
      if(typeof ensureSecurityNotification==="function") ensureSecurityNotification(req.user.id,"SHARE_REVOKED","Document share revoked","A document share was revoked.");
      res.json({success:true});
    }catch(error){ next(error); }
  });

  app.get("/api/document-share/:token",async (req,res,next)=>{
    // Apply no-cache protections to both successful and failed bearer-token lookups.
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Pragma","no-cache");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    try{
      const token=String(req.params.token || "");
      if(!/^[A-Za-z0-9_-]{30,100}$/.test(token)) return res.status(404).json({success:false,message:"Document share not found."});
      const tokenHash=crypto.createHash("sha256").update(token,"utf8").digest("hex");
      const row=database.prepare("SELECT s.document_id,s.user_id,s.expires_at,s.revoked_at,s.share_reason,d.original_name,d.mime_type,d.encrypted_path FROM secure_document_shares s JOIN secure_documents d ON d.id=s.document_id WHERE s.token_hash=? AND s.user_id=d.user_id AND d.deleted_at IS NULL").get(tokenHash);
      const expiresAt=Date.parse(row?.expires_at || "");
      if(!row || row.revoked_at || !Number.isFinite(expiresAt) || Date.now()>=expiresAt) return res.status(404).json({success:false,message:"Document share not found or expired."});
      let encryptedText;
      try { encryptedText = await readEncryptedDocument(row.encrypted_path); }
      catch (error) {
        if (error?.code === "DOCUMENT_STORAGE_NOT_FOUND") return res.status(404).json({success:false,message:"Shared document unavailable."});
        throw error;
      }
      const plaintext=decryptBuffer(JSON.parse(encryptedText),key);
      database.prepare("UPDATE secure_document_shares SET accessed_at=?, access_count=COALESCE(access_count,0)+1 WHERE token_hash=?").run(new Date().toISOString(),tokenHash);
      logEvent(row.user_id,"DOCUMENT_SHARE_ACCESSED",req);
      res.setHeader("Content-Type",row.mime_type);
      res.setHeader("Content-Disposition",`inline; filename="${safeFilename(row.original_name)}"`);
      res.setHeader("X-SecureID-Share-Reason",String(row.share_reason || "").slice(0,160));
      res.setHeader("X-SecureID-Share-Expires-At",row.expires_at);
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Pragma","no-cache");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Referrer-Policy","no-referrer");
      res.send(plaintext);
    }catch(error){ next(error); }
  });

  /*
   * PRODUCTION WALLET SHARING
   * Short-lived, encrypted, revocable share tokens.
   */
  const SHARE_TTL_MS = 15 * 60 * 1000;

  const shareFields = [
    "name",
    "age",
    "dateOfBirth",
    "address",
    "email",
    "phone",
    "identityId",
    "college",
    "studentId",
    "governmentId",
    "verificationStatus"
  ];

  try {
    database.exec(`
      CREATE TABLE IF NOT EXISTS secure_shares (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id INTEGER NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        encrypted_payload TEXT NOT NULL,
        created_at TEXT NOT NULL,
        expires_at TEXT NOT NULL,
        revoked_at TEXT,
        FOREIGN KEY(user_id) REFERENCES users(id) ON DELETE CASCADE
      );
      CREATE INDEX IF NOT EXISTS idx_secure_shares_token
        ON secure_shares(token_hash);
      CREATE INDEX IF NOT EXISTS idx_secure_shares_user
        ON secure_shares(user_id);
    `);
  } catch (shareMigrationError) {
    console.error(JSON.stringify({
      level:"error",
      event:"secure_share_migration_failed",
      message:shareMigrationError?.message || String(shareMigrationError)
    }));
  }

  function shareTokenHash(token){
    return crypto.createHash("sha256").update(token,"utf8").digest("hex");
  }

  function maskGovernmentId(value){
    const text=String(value || "").trim();
    if(!text) return "";
    if(text.length <= 4) return "****";
    return "*".repeat(Math.max(4,text.length-4)) + text.slice(-4);
  }

  database.exec(`
    CREATE TABLE IF NOT EXISTS secure_document_shares (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      document_id TEXT NOT NULL REFERENCES secure_documents(id) ON DELETE CASCADE,
      token_hash TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      revoked_at TEXT,
      share_reason TEXT,
      accessed_at TEXT,
      access_count INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_secure_document_shares_user
      ON secure_document_shares(user_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_secure_document_shares_token
      ON secure_document_shares(token_hash);
  `);

  try {
    database.exec("ALTER TABLE secure_shares ADD COLUMN accessed_at TEXT");
  } catch {}
  try {
    database.exec("ALTER TABLE secure_shares ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0");
  } catch {}
  try {
    database.exec("ALTER TABLE secure_document_shares ADD COLUMN accessed_at TEXT");
  } catch {}
  try {
    database.exec("ALTER TABLE secure_document_shares ADD COLUMN access_count INTEGER NOT NULL DEFAULT 0");
  } catch {}

  try { database.exec("ALTER TABLE secure_shares ADD COLUMN share_reason TEXT"); } catch {}
  try { database.exec("ALTER TABLE secure_document_shares ADD COLUMN share_reason TEXT"); } catch {}
  app.get("/api/security/shares",requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("Pragma","no-cache");
    try{
      const identity=database.prepare("SELECT id,created_at AS createdAt,expires_at AS expiresAt,revoked_at AS revokedAt,accessed_at AS accessedAt,access_count AS accessCount,share_reason AS shareReason,encrypted_payload AS encryptedPayload FROM secure_shares WHERE user_id=? ORDER BY created_at DESC LIMIT 100").all(req.user.id).map(row=>{
        let claims=[];
        let contextLabel="";
        try { const payload=jsonDecrypt(JSON.parse(row.encryptedPayload),key); claims=Object.keys(payload.claims || {}); if(payload.institutionCredentialId) claims.push("institutionCredential"); contextLabel=payload.contextLabel || ""; } catch {}
        return {id:String(row.id),type:"identity",createdAt:row.createdAt,expiresAt:row.expiresAt,revokedAt:row.revokedAt,accessedAt:row.accessedAt,accessCount:Number(row.accessCount||0),contextLabel,claims,verificationBadge:{verified:false,label:"Shared by account owner",assurance:"Identity claims have not been independently verified."}};
      });
      const documents=database.prepare("SELECT s.id,s.created_at AS createdAt,s.expires_at AS expiresAt,s.revoked_at AS revokedAt,s.accessed_at AS accessedAt,s.access_count AS accessCount,s.share_reason AS shareReason,d.original_name AS name FROM secure_document_shares s JOIN secure_documents d ON d.id=s.document_id WHERE s.user_id=? ORDER BY s.created_at DESC LIMIT 100").all(req.user.id).map(row=>({id:String(row.id),type:"document",name:row.name,createdAt:row.createdAt,expiresAt:row.expiresAt,revokedAt:row.revokedAt,accessedAt:row.accessedAt,accessCount:Number(row.accessCount||0),contextLabel:row.shareReason||""}));
      res.json({success:true,shares:[...identity,...documents]});
    }catch(error){next(error);}
  });

  app.post("/api/security/shares/revoke",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("Pragma","no-cache");
    try{
      const type=String(req.body?.type||"");
      const id=String(req.body?.id||"");
      if(!/^(identity|document)$/.test(type)||!/^[0-9]+$/.test(id)) return res.status(400).json({success:false,message:"Invalid share."});
      const table=type==="identity"?"secure_shares":"secure_document_shares";
      const result=database.prepare(`UPDATE ${table} SET revoked_at=? WHERE id=? AND user_id=? AND revoked_at IS NULL`).run(new Date().toISOString(),Number(id),req.user.id);
      if(!result.changes) return res.status(404).json({success:false,message:"Share not found or already revoked."});
      logEvent(req.user.id,type==="identity"?"IDENTITY_SHARE_REVOKED":"DOCUMENT_SHARE_REVOKED",req,{shareId:id});
      if(typeof ensureSecurityNotification==="function") ensureSecurityNotification(req.user.id,"SHARE_REVOKED","Secure share revoked","A secure share was revoked and can no longer be used.");
      res.json({success:true});
    }catch(error){next(error);}
  });

  app.get("/api/wallet",requireAuth,(req,res,next)=>{
    try{
      const row=database.prepare(`
        SELECT risk,locked,
          share_name,share_age,share_date_of_birth,share_address,
          share_email,share_phone,share_identity_id,share_college,
          share_student_id,share_government_id,share_verification_status
        FROM wallet_settings
        WHERE user_id=?
      `).get(req.user.id);

      res.json({
        success:true,
        risk:Number(row?.risk || 0),
        locked:Boolean(row?.locked),
        shareData:{
          name:Boolean(row?.share_name),
          age:Boolean(row?.share_age),
          dateOfBirth:Boolean(row?.share_date_of_birth),
          address:Boolean(row?.share_address),
          email:Boolean(row?.share_email),
          phone:Boolean(row?.share_phone),
          identityId:Boolean(row?.share_identity_id),
          college:Boolean(row?.share_college),
          studentId:Boolean(row?.share_student_id),
          governmentId:Boolean(row?.share_government_id),
          verificationStatus:Boolean(row?.share_verification_status)
        }
      });
    }catch(error){ next(error); }
  });

  
// SECUREID_LOCK_REVOKES_SHARES
app.post("/api/wallet/lock", enforceSameOrigin, requireAuth, requireMfaProduction, async (req, res, next) => {
  try {
    const locked = Boolean(req.body?.locked);

    database.prepare(
      "UPDATE wallet_settings SET locked = ? WHERE user_id = ?"
    ).run(locked ? 1 : 0, req.user.id);

    if (locked) {
      database.prepare(
        "UPDATE secure_shares SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL"
      ).run(req.user.id);
      database.prepare(
        "UPDATE secure_document_shares SET revoked_at = CURRENT_TIMESTAMP WHERE user_id = ? AND revoked_at IS NULL"
      ).run(req.user.id);
    }

    if (typeof logEvent === "function") {
      logEvent(req.user.id, locked ? "WALLET_LOCKED" : "WALLET_UNLOCKED",req);
    }
    if(typeof ensureSecurityNotification==="function") ensureSecurityNotification(req.user.id,locked?"WALLET_LOCKED":"WALLET_UNLOCKED",locked?"Wallet locked":"Wallet unlocked",locked?"Identity sharing was paused and active shares were revoked.":"Your SecureID wallet was unlocked.");

    res.json({
      success: true,
      locked,
      sharesRevoked: locked,
      wallet: getWalletState(req.user.id)
    });
  } catch (error) {
    next(error);
  }
});

app.get("/api/identity/issued-credentials",requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","private, no-store");
    res.setHeader("Pragma","no-cache");
    try{
      const credentials=database.prepare(`
        SELECT c.id AS certificateId,c.institution_id AS institutionId,i.name AS institutionName,
          c.certificate_type AS certificateType,c.serial_number AS serialNumber,
          c.student_name AS studentName,c.student_number AS studentNumber,c.purpose,c.issued_at AS issuedAt
        FROM institution_certificates c
        JOIN institutions i ON i.id=c.institution_id
        JOIN institution_memberships m ON m.institution_id=c.institution_id AND m.user_id=c.student_user_id AND m.role='student'
        WHERE c.student_user_id=? AND c.revoked_at IS NULL AND m.status='active'
        ORDER BY c.issued_at DESC LIMIT 100
      `).all(req.user.id);
      return res.json({success:true,credentials});
    }catch(error){next(error);}
  });

  app.post("/api/wallet/share",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      enforceShareRateLimit(database, req, req.user.id);
      assertWalletUnlocked(req.user.id);

      if(!req.user.mfaVerified){
        return res.status(403).json({
          success:false,
          message:"MFA verification is required before sharing identity data."
        });
      }

      const institutionCredentialId=String(req.body?.institutionCredentialId||"").trim();
      let institutionCredential=null;
      if(institutionCredentialId){
        institutionCredential=database.prepare("SELECT c.id,c.institution_id AS institutionId,c.student_user_id AS studentUserId,c.certificate_type AS certificateType,c.serial_number AS serialNumber,c.student_name AS studentName,c.student_number AS studentNumber,c.purpose,c.issued_at AS issuedAt,i.name AS institutionName FROM institution_certificates c JOIN institutions i ON i.id=c.institution_id JOIN institution_memberships m ON m.institution_id=c.institution_id AND m.user_id=c.student_user_id AND m.role='student' WHERE c.id=? AND c.student_user_id=? AND c.revoked_at IS NULL AND m.status='active'").get(institutionCredentialId,req.user.id);
        if(!institutionCredential) return res.status(404).json({success:false,code:"ACTIVE_INSTITUTION_CREDENTIAL_REQUIRED",message:"Only an active, non-revoked institution-issued credential linked to your account can be shared."});
      }
      const row=database.prepare("SELECT encrypted_data FROM identity_profiles WHERE user_id=?").get(req.user.id);
      if(!row&&!institutionCredential) return res.status(404).json({success:false,message:"Identity profile not found."});
      const profile=row?jsonDecrypt(JSON.parse(row.encrypted_data),key):{};
      const share_reason=String(req.body?.share_reason || "").trim().replace(/\s+/g," ");
      if(share_reason.length>160) return res.status(400).json({success:false,message:"Share share_reason must be 160 characters or fewer."});
      const selected={};

      for(const field of shareFields){
        if(req.body?.[field] === true){
          if(field === "verificationStatus"){
            const proofRows=database.prepare(
              "SELECT document_category FROM secure_documents WHERE user_id=? AND document_category IN ('student_id','institution_proof') AND deleted_at IS NULL"
            ).all(req.user.id);
            const hasStudentProof=proofRows.some((item)=>item.document_category==="student_id");
            const hasInstitutionProof=proofRows.some((item)=>item.document_category==="institution_proof");
            // This reports document-submission progress only. It must never imply
            // that a college or government source has independently verified the person.
            selected.verificationStatus=hasStudentProof && hasInstitutionProof
              ? "Student and institution proofs submitted — pending independent review"
              : hasStudentProof || hasInstitutionProof
                ? "Proofs partially submitted — not verified"
                : "No student verification proofs submitted";
          }else{
            const value=field==="governmentId"
              ? maskGovernmentId(profile[field])
              : profile[field] ?? "";
            // Never include empty claims in a share payload. A selected field
            // without a value should not render as a blank identity claim.
            if(String(value).trim()) selected[field]=value;
          }
        }
      }

      if(!Object.values(selected).some((value)=>String(value ?? "").trim())&&!institutionCredential){
        return res.status(400).json({
          success:false,
          message:"Select at least one identity field or an institution-issued credential to share."
        });
      }

      const now=Date.now();
      const expiresAt=new Date(now+SHARE_TTL_MS);
      const token=crypto.randomBytes(32).toString("base64url");

      if(shareFields.some(field=>typeof req.body?.[field]==="boolean")){
      database.prepare(`
        UPDATE wallet_settings SET
          share_name=?,
          share_age=?,
          share_date_of_birth=?,
          share_address=?,
          share_email=?,
          share_phone=?,
          share_identity_id=?,
          share_college=?,
          share_student_id=?,
          share_government_id=?,
          share_verification_status=?
        WHERE user_id=?
      `).run(
        req.body?.name===true?1:0,
        req.body?.age===true?1:0,
        req.body?.dateOfBirth===true?1:0,
        req.body?.address===true?1:0,
        req.body?.email===true?1:0,
        req.body?.phone===true?1:0,
        req.body?.identityId===true?1:0,
        req.body?.college===true?1:0,
        req.body?.studentId===true?1:0,
        req.body?.governmentId===true?1:0,
        req.body?.verificationStatus===true?1:0,
        req.user.id
      );
      }

      database.prepare(`
        INSERT INTO secure_shares
          (user_id,token_hash,encrypted_payload,created_at,expires_at,share_reason)
        VALUES (?,?,?,?,?,?)
      `).run(
        req.user.id,
        shareTokenHash(token),
        JSON.stringify(jsonEncrypt({
          claims:selected,
          ownerUserId:req.user.id,
          contextLabel:share_reason,
          institutionCredentialId:institutionCredential?.id || null
        },key)),
        new Date(now).toISOString(),
        expiresAt.toISOString(),
        share_reason
      );

      logEvent(req.user.id,"IDENTITY_SHARED",req);
      if(typeof ensureSecurityNotification==="function") ensureSecurityNotification(req.user.id,"SHARE_CREATED","Identity share created","A new secure identity share was created. Check its purpose and expiry in Share management.");

      // Share tokens are bearer credentials; keep the creation response out of browser and proxy caches.
      res.setHeader("Cache-Control","no-store");
      res.setHeader("Pragma","no-cache");
      res.json({
        success:true,
        shareToken:token,
        shareExpiresAt:expiresAt.toISOString(),
        wallet:getWalletState(req.user.id)
      });
    }catch(error){ next(error); }
  });

  app.post("/api/wallet/share/revoke",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Pragma","no-cache");
    try{
      database.prepare(`
        UPDATE secure_shares
        SET revoked_at=?
        WHERE user_id=? AND revoked_at IS NULL
      `).run(new Date().toISOString(),req.user.id);

      logEvent(req.user.id,"IDENTITY_SHARES_REVOKED",req);

      res.json({success:true});
    }catch(error){ next(error); }
  });

  app.get("/api/share/:token",(req,res,next)=>{
    // Identity claims and bearer tokens must never be cached, including 404 responses.
    res.setHeader("Cache-Control","no-store");
    res.setHeader("Pragma","no-cache");
    res.setHeader("X-Content-Type-Options","nosniff");
    res.setHeader("Referrer-Policy","no-referrer");
    try{
      const token=String(req.params.token || "");

      if(!/^[A-Za-z0-9_-]{30,100}$/.test(token)){
        return res.status(404).json({
          success:false,
          message:"Share not found."
        });
      }

      const row=database.prepare(`
        SELECT encrypted_payload,created_at,expires_at,revoked_at
        FROM secure_shares
        WHERE token_hash=?
      `).get(shareTokenHash(token));

      if(!row || row.revoked_at || Date.now() >= Date.parse(row.expires_at)){
        return res.status(404).json({
          success:false,
          message:"Share not found or expired."
        });
      }

      const payload=jsonDecrypt(JSON.parse(row.encrypted_payload),key);
      let institutionCredential=null,credentialVerification=null;
      if(payload.institutionCredentialId){
        const credential=database.prepare(`
          SELECT c.certificate_type AS certificateType,c.serial_number AS serialNumber,
            c.student_name AS studentName,c.student_number AS studentNumber,c.purpose,
            c.issued_at AS issuedAt,i.name AS institutionName
          FROM institution_certificates c
          JOIN institutions i ON i.id=c.institution_id
          JOIN institution_memberships m ON m.institution_id=c.institution_id AND m.user_id=c.student_user_id AND m.role='student'
          WHERE c.id=? AND c.student_user_id=? AND c.revoked_at IS NULL AND m.status='active'
        `).get(payload.institutionCredentialId,payload.ownerUserId);
        if(credential){
          institutionCredential=credential;
          credentialVerification={
            verified:true,
            label:"Institution-issued credential",
            assurance:"This credential is currently active in the issuing institution's SecureID registry. It is not a government identity verification."
          };
        }else{
          credentialVerification={
            verified:false,
            label:"Institution credential is no longer active",
            assurance:"The issuing institution revoked this credential or the student's institution membership is no longer active."
          };
        }
      }

      database.prepare("UPDATE secure_shares SET accessed_at=?, access_count=COALESCE(access_count,0)+1 WHERE token_hash=?").run(new Date().toISOString(),shareTokenHash(token));
      logEvent(payload.ownerUserId,"IDENTITY_SHARE_ACCESSED",req);

      res.setHeader("Cache-Control","no-store");
      res.setHeader("X-Content-Type-Options","nosniff");

      res.json({
        success:true,
        claims:payload.claims,
        institutionCredential,
        credentialVerification,
        contextLabel:payload.contextLabel || "",
        verificationBadge:{
          verified:false,
          label:"Shared by account owner",
          assurance:"Identity claims are user-provided and have not been independently verified.",
          issuedAt:row.created_at,
          expiresAt:row.expires_at
        },
        createdAt:row.created_at,
        expiresAt:row.expires_at
      });
    }catch(error){ next(error); }
  });

  /*
   * College pilot interest capture. This stores only institution/workflow
   * metadata, never identity documents or student identity numbers. Each
   * account can read only its own requests; this is not yet a college review
   * portal or a confirmed paid partnership.
   */
  const allowedPilotWorkflows = new Set([
    "Student onboarding",
    "Document submission tracking",
    "Staff review queue",
    "Shareable student credentials",
    "Audit history and reports"
  ]);
  const allowedPilotRoles = new Set([
    "Student", "Faculty", "College administrator", "IT / security team", "Other"
  ]);
  const allowedStudentCounts = new Set([
    "Under 500", "500–2,000", "2,001–10,000", "Over 10,000", "Not sure"
  ]);
  function pilotRequestView(row) {
    const data = jsonDecrypt(JSON.parse(row.encrypted_data), key);
    return {
      id: row.id,
      institutionName: data.institutionName,
      role: data.role,
      studentCount: data.studentCount,
      workflows: data.workflows,
      notes: data.notes,
      status: row.status,
      createdAt: row.created_at
    };
  }
  /*
   * INSTITUTION MEMBERSHIP SELF-VIEW
   * Roles are provisioned out-of-band by a trusted operator. The public API
   * intentionally exposes no invite, role-change, or membership-creation route.
   */
  app.get("/api/institutions/memberships", requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      res.setHeader("Cache-Control", "private, no-store");
      const memberships = database.prepare(`
        SELECT
          m.institution_id AS institutionId,
          i.name AS institutionName,
          i.institution_type AS institutionType,
          CASE
            WHEN EXISTS (SELECT 1 FROM institution_membership_role_grants g WHERE g.membership_id=m.id AND g.role='warden') THEN 'warden'
            WHEN EXISTS (SELECT 1 FROM institution_staff_access s WHERE s.membership_id=m.id) THEN 'staff'
            ELSE m.role
          END AS role,
          m.role AS baseRole,
          m.status AS status,
          m.created_at AS joinedAt
        FROM institution_memberships m
        INNER JOIN institutions i ON i.id = m.institution_id
        WHERE m.user_id = ?
        ORDER BY i.name COLLATE NOCASE
        LIMIT 50
      `).all(req.user.id);
      res.json({ success: true, memberships });
    } catch (error) { next(error); }
  });

  app.get("/api/college-pilot/requests", requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      res.setHeader("Cache-Control", "private, no-store");
      const rows = database.prepare(
        "SELECT id, encrypted_data, status, created_at FROM college_pilot_requests WHERE user_id=? ORDER BY created_at DESC LIMIT 25"
      ).all(req.user.id);
      res.json({ success: true, requests: rows.map(pilotRequestView) });
    } catch (error) { next(error); }
  });
  app.post("/api/college-pilot/requests", enforceSameOrigin, requireAuth, requireMfaProduction, (req, res, next) => {
    try {
      const body = req.body || {};
      const institutionName = String(body.institutionName || "").trim();
      const role = String(body.role || "");
      const studentCount = String(body.studentCount || "");
      const workflows = Array.isArray(body.workflows) ? [...new Set(body.workflows.map(String))] : [];
      const notes = String(body.notes || "").trim();
      if (!institutionName || institutionName.length > 120) {
        return res.status(400).json({ success: false, message: "Enter an institution name up to 120 characters." });
      }
      if (!allowedPilotRoles.has(role) || !allowedStudentCounts.has(studentCount) ||
          workflows.length < 1 || workflows.length > allowedPilotWorkflows.size ||
          workflows.some(item => !allowedPilotWorkflows.has(item)) || notes.length > 500) {
        return res.status(400).json({ success: false, message: "Review the pilot form fields and try again." });
      }
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      const payload = { institutionName, role, studentCount, workflows, notes };
      database.prepare(
        "INSERT INTO college_pilot_requests (id, user_id, encrypted_data, status, created_at, updated_at) VALUES (?, ?, ?, 'received', ?, ?)"
      ).run(id, req.user.id, JSON.stringify(jsonEncrypt(payload, key)), now, now);
      if (typeof logEvent === "function") logEvent(req.user.id, "COLLEGE_PILOT_INTEREST_CREATED", req);
      res.setHeader("Cache-Control", "private, no-store");
      res.status(201).json({
        success: true,
        request: { id, ...payload, status: "received", createdAt: now }
      });
    } catch (error) { next(error); }
  });


  // Trusted SecureID operator provisioning. No public self-enrollment or self-role assignment.
  function requireTrustedInstitutionOperator(req, res, next) {
    if (req.user?.role !== "owner") return res.status(403).json({ success: false, code: "OWNER_REQUIRED", message: "Trusted SecureID operator access is required." });
    if (!req.user?.mfaVerified) return res.status(403).json({ success: false, code: "MFA_REQUIRED", message: "MFA verification is required." });
    next();
  }
  function getInstitutionMembership(userId, institutionId) {
    return database.prepare("SELECT id, institution_id, CASE WHEN EXISTS (SELECT 1 FROM institution_membership_role_grants g WHERE g.membership_id=institution_memberships.id AND g.role='warden') AND role!='institution_admin' THEN 'warden' WHEN EXISTS (SELECT 1 FROM institution_staff_access s WHERE s.membership_id=institution_memberships.id) THEN 'staff' ELSE role END AS role, role AS baseRole, status, EXISTS (SELECT 1 FROM institution_membership_role_grants g WHERE g.membership_id=institution_memberships.id AND g.role='warden') AS hasWardenRole FROM institution_memberships WHERE user_id=? AND institution_id=? LIMIT 1").get(userId, institutionId);
  }
  function hasInstitutionFeature(institutionId, feature) {
    const row=database.prepare("SELECT status,features_json,starts_at,ends_at FROM institution_subscriptions WHERE institution_id=?").get(institutionId);
    if(!row||!["pilot","active"].includes(row.status)) return false;
    if(row.status==="active"){
      const payment=database.prepare("SELECT payment_status FROM institution_partnership_profiles WHERE institution_id=?").get(institutionId);
      if(payment?.payment_status!=="verified") return false;
    }
    const now=Date.now(),starts=row.starts_at?Date.parse(row.starts_at):0,ends=row.ends_at?Date.parse(row.ends_at):Infinity;
    if((starts&&now<starts)||(ends&&now>=ends)) return false;
    // Staff attendance access is a core school operation included in the no-cost pilot tier.
    if(feature==="staff_management"&&row.status==="pilot") return true;
    let features=[];try{features=JSON.parse(row.features_json||"[]");}catch{}
    return Array.isArray(features)&&features.includes(feature);
  }
  function hasInstitutionRole(membership, role) {
    if (!membership || membership.status !== "active") return false;
    if (membership.role === role) return true;
    if (role === "warden") return Boolean(database.prepare(
      "SELECT 1 FROM institution_membership_role_grants WHERE membership_id=? AND role='warden' LIMIT 1"
    ).get(membership.id));
    return false;
  }
  function addInstitutionReviewAudit(submissionId, institutionId, actorUserId, action, fromStatus = null, toStatus = null) {
    database.prepare("INSERT INTO institution_review_audit (id,submission_id,institution_id,actor_user_id,action,from_status,to_status,created_at) VALUES (?,?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(), submissionId, institutionId, actorUserId, action, fromStatus, toStatus, new Date().toISOString());
  }
  function addInstitutionReviewDocumentAccessAudit(req,submission,outcome) {
    database.prepare("INSERT INTO institution_review_document_access_audit(id,submission_id,institution_id,document_id,actor_user_id,outcome,request_id,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(),submission.id,submission.institution_id,submission.document_id,req.user.id,outcome,String(req.get("X-Request-Id")||"").slice(0,100)||null,new Date().toISOString());
  }
  // Passwordless invitation handoff: the principal shares a one-time link; only the
  // signed-in, email-verified account matching the invitation can accept it.
  app.post("/api/institutions/:institutionId/staff-invitations", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const email=String(req.body?.email||"").trim().toLowerCase();
      const actorEmail=String(database.prepare("SELECT email FROM users WHERE id=?").get(req.user.id)?.email||"").trim().toLowerCase();
      const actor=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(actor,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      if(!hasInstitutionFeature(institutionId,"staff_management")) return res.status(403).json({success:false,message:"Staff management is not enabled for this institution."});
      const emailParts=email.split("@");
      const validEmail=email.length<=254&&emailParts.length===2&&emailParts[0].length>0&&emailParts[0].length<=64&&emailParts[1].length>0&&emailParts[1].length<=253&&emailParts[1].includes(".")&&!emailParts[1].startsWith(".")&&!emailParts[1].endsWith(".")&&!emailParts[1].includes("..")&&!/[\s<>]/.test(email);
      if(!validEmail) return res.status(400).json({success:false,message:"Enter a valid staff email address."});
      if(email===actorEmail || (process.env.OWNER_EMAIL && email===String(process.env.OWNER_EMAIL).trim().toLowerCase())) return res.status(403).json({success:false,code:"PLATFORM_OWNER_ISOLATED",message:"The Platform Owner cannot be invited as school staff."});
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if(!institution) return res.status(404).json({success:false,message:"Institution was not found."});
      const existingUser=database.prepare("SELECT id FROM users WHERE lower(email)=?").get(email);
      if(existingUser && database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,existingUser.id)) return res.status(409).json({success:false,message:"This account already has a membership in the selected institution."});
      const now=new Date(),expiresAt=new Date(now.getTime()+7*24*60*60*1000).toISOString();
      const rawToken=crypto.randomBytes(32).toString("base64url"),tokenHash=crypto.createHash("sha256").update(rawToken).digest("hex");
      const inviteId=crypto.randomUUID(),createdAt=now.toISOString();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("UPDATE institution_staff_invitations SET revoked_at=? WHERE institution_id=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL").run(createdAt,institutionId,email);
        database.prepare("INSERT INTO institution_staff_invitations(id,institution_id,email,token_hash,invited_by,expires_at,created_at) VALUES(?,?,?,?,?,?,?)").run(inviteId,institutionId,email,tokenHash,req.user.id,expiresAt,createdAt);
        database.exec("COMMIT");
      } catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_STAFF_INVITATION_CREATED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({success:true,invitation:{id:inviteId,email,institutionName:institution.name,expiresAt,acceptancePath:"/?page=college&token="+encodeURIComponent(rawToken)}});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/staff-invitations/accept", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const token=String(req.body?.token||"").trim(),email=String(database.prepare("SELECT email FROM users WHERE id=?").get(req.user.id)?.email||"").trim().toLowerCase();
      if(token.length<32||token.length>128) return res.status(400).json({success:false,message:"This staff invitation link is invalid."});
      const verified=database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id=?").get(req.user.id);
      if(!verified?.verified_at) return res.status(403).json({success:false,code:"STAFF_EMAIL_NOT_VERIFIED",message:"Verify your SecureID email before accepting a school invitation."});
      if(process.env.OWNER_EMAIL && email===String(process.env.OWNER_EMAIL).trim().toLowerCase()) return res.status(403).json({success:false,code:"PLATFORM_OWNER_ISOLATED",message:"The Platform Owner cannot accept a school staff invitation."});
      const tokenHash=crypto.createHash("sha256").update(token).digest("hex"),now=new Date().toISOString();
      const invite=database.prepare("SELECT * FROM institution_staff_invitations WHERE token_hash=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?").get(tokenHash,email,now);
      if(!invite) return res.status(404).json({success:false,message:"This invitation is invalid, expired, revoked, or belongs to another email account."});
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(invite.institution_id);
      if(!institution || !hasInstitutionFeature(invite.institution_id,"staff_management")) return res.status(403).json({success:false,message:"Staff access is not currently enabled for this institution."});
      if(database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(invite.institution_id,req.user.id)) return res.status(409).json({success:false,message:"Your account already has a membership in this institution."});
      const membershipId=crypto.randomUUID();
      database.exec("BEGIN IMMEDIATE");
      try {
        const freshInvite=database.prepare("SELECT * FROM institution_staff_invitations WHERE id=? AND token_hash=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?").get(invite.id,tokenHash,email,now);
        if(!freshInvite){database.exec("ROLLBACK");return res.status(404).json({success:false,message:"This invitation has already been used or is no longer valid."});}
        if(database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(freshInvite.institution_id,req.user.id)){database.exec("ROLLBACK");return res.status(409).json({success:false,message:"Your account already has a membership in this institution."});}
        database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,'read_only','active',?,?)").run(membershipId,freshInvite.institution_id,req.user.id,now,now);
        database.prepare("INSERT INTO institution_staff_access(membership_id,granted_by,created_at) VALUES(?,?,?)").run(membershipId,freshInvite.invited_by,now);
        database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,to_role,to_status,created_at) VALUES(?,?,?,?,?,'staff_invitation_accepted','staff','active',?)").run(crypto.randomUUID(),freshInvite.institution_id,membershipId,freshInvite.invited_by,req.user.id,now);
        const consumed=database.prepare("UPDATE institution_staff_invitations SET accepted_at=? WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL").run(now,freshInvite.id);
        if(!consumed.changes) throw new Error("Staff invitation was already consumed.");
        database.exec("COMMIT");
      } catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_STAFF_INVITATION_ACCEPTED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({success:true,membership:{membershipId,institutionId:institution.id,institutionName:institution.name,role:"staff",status:"active"}});
    } catch(error){next(error);}
  });
  app.get("/api/institutions/:institutionId/staff-invitations", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||""),actor=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(actor,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      const invitations=database.prepare("SELECT id,email,expires_at AS expiresAt,accepted_at AS acceptedAt,revoked_at AS revokedAt,created_at AS createdAt FROM institution_staff_invitations WHERE institution_id=? ORDER BY created_at DESC LIMIT 100").all(institutionId);
      res.setHeader("Cache-Control","private, no-store");return res.json({success:true,invitations});
    } catch(error){next(error);}
  });
  app.delete("/api/institutions/:institutionId/staff-invitations/:invitationId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||""),actor=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(actor,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      const now=new Date().toISOString(),result=database.prepare("UPDATE institution_staff_invitations SET revoked_at=? WHERE id=? AND institution_id=? AND accepted_at IS NULL AND revoked_at IS NULL").run(now,String(req.params.invitationId||""),institutionId);
      if(!result.changes) return res.status(404).json({success:false,message:"A pending invitation was not found."});
      return res.json({success:true,revoked:true});
    } catch(error){next(error);}
  });

  // Institution-admin managed teacher/staff onboarding. Staff first create and verify
  // their own SecureID account; an active school admin then links that account.
  app.get("/api/institutions/:institutionId/staff-memberships", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(membership,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      if(!hasInstitutionFeature(institutionId,"staff_management")) return res.status(403).json({success:false,message:"Staff management is not enabled for this institution."});
      const staff=database.prepare(`
        SELECT m.id AS membershipId,m.user_id AS userId,u.email,'staff' AS role,m.status,m.created_at AS joinedAt
        FROM institution_memberships m
        INNER JOIN institution_staff_access s ON s.membership_id=m.id
        INNER JOIN users u ON u.id=m.user_id
        WHERE m.institution_id=?
        ORDER BY u.email COLLATE NOCASE LIMIT 300
      `).all(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,staff});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/:institutionId/staff-memberships", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const email=String(req.body?.email||"").trim().toLowerCase();
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(membership,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      if(!hasInstitutionFeature(institutionId,"staff_management")) return res.status(403).json({success:false,message:"Staff management is not enabled for this institution."});
      if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||email.length>254) return res.status(400).json({success:false,message:"Enter a valid staff email address."});
      const user=database.prepare("SELECT id,email FROM users WHERE lower(email)=?").get(email);
      if(!user) return res.status(404).json({success:false,message:"No SecureID account found for this email. Ask the staff member to register first."});
      const verified=database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id=?").get(user.id);
      if(!verified?.verified_at) return res.status(403).json({success:false,code:"STAFF_EMAIL_NOT_VERIFIED",message:"Staff member must verify their email before school activation."});
      if(user.id===req.user.id || (process.env.OWNER_EMAIL && email===String(process.env.OWNER_EMAIL).trim().toLowerCase())) return res.status(403).json({success:false,code:"PLATFORM_OWNER_ISOLATED",message:"The SecureID Platform Owner cannot be assigned a school staff membership."});
      if(database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,user.id)) return res.status(409).json({success:false,message:"This account already has a membership in the selected institution."});
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if(!institution) return res.status(404).json({success:false,message:"Institution was not found."});
      const id=crypto.randomUUID(),now=new Date().toISOString();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,'read_only','active',?,?)").run(id,institutionId,user.id,now,now);
        database.prepare("INSERT INTO institution_staff_access(membership_id,granted_by,created_at) VALUES(?,?,?)").run(id,req.user.id,now);
        database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,to_role,to_status,created_at) VALUES(?,?,?,?,?,'staff_membership_provisioned','staff','active',?)").run(crypto.randomUUID(),institutionId,id,req.user.id,user.id,now);
      database.exec("COMMIT");
      } catch (transactionError) {
        try { database.exec("ROLLBACK"); } catch {}
        throw transactionError;
      }
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_STAFF_MEMBERSHIP_PROVISIONED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.status(201).json({success:true,staff:{membershipId:id,institutionId,institutionName:institution.name,userId:user.id,email:user.email,role:"staff",displayRole:"Teacher / Staff",status:"active",joinedAt:now}});
    } catch(error){next(error);}
  });

  app.patch("/api/institutions/:institutionId/staff-memberships/:membershipId", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const membershipId=String(req.params.membershipId||"");
      const status=String(req.body?.status||"");
      const actor=getInstitutionMembership(req.user.id,institutionId);
      if(!hasInstitutionRole(actor,"institution_admin")) return res.status(403).json({success:false,message:"Active Institution Admin access is required."});
      if(!hasInstitutionFeature(institutionId,"staff_management")) return res.status(403).json({success:false,message:"Staff management is not enabled for this institution."});
      if(!["active","suspended"].includes(status)) return res.status(400).json({success:false,message:"Choose active or suspended staff access."});
      const target=database.prepare("SELECT m.id,m.user_id AS userId,m.status,u.email FROM institution_memberships m INNER JOIN institution_staff_access s ON s.membership_id=m.id INNER JOIN users u ON u.id=m.user_id WHERE m.id=? AND m.institution_id=?").get(membershipId,institutionId);
      if(!target) return res.status(404).json({success:false,message:"Staff membership was not found."});
      if(target.userId===req.user.id) return res.status(409).json({success:false,message:"You cannot change your own staff membership."});
      if(target.status===status) return res.json({success:true,membership:{membershipId,status}});
      const now=new Date().toISOString();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("UPDATE institution_memberships SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(status,now,membershipId,institutionId);
        database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,from_role,to_role,from_status,to_status,created_at) VALUES(?,?,?,?,?,'staff_membership_status_changed','staff','staff',?,?,?)").run(crypto.randomUUID(),institutionId,membershipId,req.user.id,target.userId,target.status,status,now);
      database.exec("COMMIT");
      } catch (transactionError) {
        try { database.exec("ROLLBACK"); } catch {}
        throw transactionError;
      }
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_STAFF_MEMBERSHIP_STATUS_CHANGED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,membership:{membershipId,status,email:target.email}});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/:institutionId/subscription", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!membership||membership.status!=="active") return res.status(403).json({success:false,message:"An active institution membership is required."});
      const row=database.prepare("SELECT plan_key AS planKey,status,features_json AS featuresJson,starts_at AS startsAt,ends_at AS endsAt,updated_at AS updatedAt FROM institution_subscriptions WHERE institution_id=?").get(institutionId);
      let features=[];try{features=JSON.parse(row?.featuresJson||"[]");}catch{}
      const now=Date.now(),starts=row?.startsAt?Date.parse(row.startsAt):0,ends=row?.endsAt?Date.parse(row.endsAt):Infinity;
      const active=Boolean(row&&["pilot","active"].includes(row.status)&&(!starts||now>=starts)&&(!ends||now<ends));
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,subscription:{planKey:row?.planKey||"none",status:row?.status||"unassigned",active,features:active?features:[],startsAt:row?.startsAt||null,endsAt:row?.endsAt||null}});
    } catch(error) { next(error); }
  });
  app.get("/api/admin/institutions/:institutionId/subscription", requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const row=database.prepare("SELECT plan_key AS planKey,status,features_json AS featuresJson,starts_at AS startsAt,ends_at AS endsAt,updated_at AS updatedAt FROM institution_subscriptions WHERE institution_id=?").get(institutionId);
      if(!row) return res.status(404).json({success:false,message:"Subscription record was not found."});
      let features=[];try{features=JSON.parse(row.featuresJson||"[]");}catch{}
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,subscription:{...row,features}});
    } catch(error) { next(error); }
  });
  app.put("/api/admin/institutions/:institutionId/subscription", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const institution=database.prepare("SELECT id FROM institutions WHERE id=?").get(institutionId);
      if(!institution) return res.status(404).json({success:false,message:"Institution was not found."});
      if(database.prepare("SELECT status FROM institution_lifecycle WHERE institution_id=?").get(institutionId)?.status==="offboarded") return res.status(409).json({success:false,code:"INSTITUTION_OFFBOARDED",message:"Reactivate this institution before changing its subscription."});
      const planKey=String(req.body?.planKey||"").trim().slice(0,40);
      const status=String(req.body?.status||"");
      const features=Array.isArray(req.body?.features)?[...new Set(req.body.features.map(String))]:[];
      const allowedFeatures=new Set(["hostel","scholarship","student_submissions","academics","student_management","staff_management","students","staff","finance","admissions","homework","notices","library","calendar","examinations","timetable","reports","certificates","grievances","queue"]);
      const startsAt=req.body?.startsAt?String(req.body.startsAt):null;
      const endsAt=req.body?.endsAt?String(req.body.endsAt):null;
      if(!planKey||!["pilot","active","past_due","suspended","expired"].includes(status)||features.length>allowedFeatures.size||features.some(feature=>!allowedFeatures.has(feature)))
        return res.status(400).json({success:false,message:"Enter a plan name, valid status and supported feature entitlements."});
      if(startsAt&&(!Number.isFinite(Date.parse(startsAt)))||endsAt&&(!Number.isFinite(Date.parse(endsAt)))||(startsAt&&endsAt&&Date.parse(endsAt)<=Date.parse(startsAt)))
        return res.status(400).json({success:false,message:"Enter a valid subscription date range."});
      const now=new Date().toISOString();
      database.prepare("INSERT INTO institution_subscriptions(institution_id,plan_key,status,features_json,starts_at,ends_at,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET plan_key=excluded.plan_key,status=excluded.status,features_json=excluded.features_json,starts_at=excluded.starts_at,ends_at=excluded.ends_at,updated_by=excluded.updated_by,updated_at=excluded.updated_at")
        .run(institutionId,planKey,status,JSON.stringify(features),startsAt,endsAt,req.user.id,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_SUBSCRIPTION_UPDATED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,subscription:{institutionId,planKey,status,features,startsAt,endsAt,updatedAt:now}});
    } catch(error) { next(error); }
  });
  app.post("/api/admin/institutions", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const name=String(req.body?.name||"").trim();
      if(!name||name.length>160) return res.status(400).json({success:false,message:"Institution name must be 1–160 characters."});
      const institutionType=["school","college","university"].includes(req.body?.institutionType)?req.body.institutionType:"school";
      const id=crypto.randomUUID(), now=new Date().toISOString();
      database.prepare("INSERT INTO institutions(id,name,institution_type,created_at) VALUES(?,?,?,?)").run(id,name,institutionType,now);
      database.prepare(`INSERT INTO institution_subscriptions(institution_id,plan_key,status,features_json,starts_at,updated_by,updated_at) VALUES(?,'school-pilot','pilot','["hostel","scholarship","student_submissions","academics","student_management","staff_management","students","staff","finance","admissions","homework","notices","library","calendar","examinations","timetable","reports","certificates","grievances","queue"]',?,?,?)`)
        .run(id,now,req.user.id,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_CREATED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,institution:{id,name,institutionType,createdAt:now}});
    } catch(error){next(error);}
  });
  app.post("/api/admin/institutions/:institutionId/membership-roles", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"");
      const userId=String(req.body?.userId||"");
      const role=String(req.body?.role||"");
      const action=String(req.body?.action||"grant");
      if(!userId||userId.length>128||role!=="warden"||!["grant","revoke"].includes(action))
        return res.status(400).json({success:false,message:"Choose a valid account, Warden role and grant/revoke action."});
      const membership=database.prepare("SELECT id,role,status FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,userId);
      if(!membership) return res.status(404).json({success:false,message:"Create an institution membership before assigning the Warden role."});
      const now=new Date().toISOString();
      const changed=action==="grant"
        ? database.prepare("INSERT OR IGNORE INTO institution_membership_role_grants(id,membership_id,role,granted_by,created_at) VALUES(?,?,'warden',?,?)").run(crypto.randomUUID(),membership.id,req.user.id,now).changes
        : database.prepare("DELETE FROM institution_membership_role_grants WHERE membership_id=? AND role='warden'").run(membership.id).changes;
      if(changed) database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,from_role,to_role,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(crypto.randomUUID(),institutionId,membership.id,req.user.id,userId,action==="grant"?"warden_role_granted":"warden_role_revoked",membership.role,action==="grant"?"warden":membership.role,membership.status,membership.status,now);
      if(typeof logEvent==="function") logEvent(req.user.id,action==="grant"?"INSTITUTION_WARDEN_GRANTED":"INSTITUTION_WARDEN_REVOKED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,userId,role:"warden",action});
    } catch(error) { next(error); }
  });
  app.post("/api/admin/institutions/:institutionId/memberships", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||""), userId=String(req.body?.userId||""), role=String(req.body?.role||"");
      if(!userId||userId.length>128||!["student","reviewer","institution_admin","read_only"].includes(role)) return res.status(400).json({success:false,message:"Choose a valid account and role."});
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if(database.prepare("SELECT status FROM institution_lifecycle WHERE institution_id=?").get(institutionId)?.status==="offboarded") return res.status(409).json({success:false,code:"INSTITUTION_OFFBOARDED",message:"Reactivate this institution before provisioning memberships."});
      const user=database.prepare("SELECT id,email FROM users WHERE id=?").get(userId);
      if(!institution||!user) return res.status(404).json({success:false,message:"Institution or user account was not found."});
      if(userId===req.user.id || (process.env.OWNER_EMAIL && String(user.email||"").trim().toLowerCase()===String(process.env.OWNER_EMAIL).trim().toLowerCase())) return res.status(403).json({success:false,code:"PLATFORM_OWNER_ISOLATED",message:"The SecureID Platform Owner cannot be assigned an institution operations membership."});
      if(database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,userId)) return res.status(409).json({success:false,message:"Membership already exists."});
      const id=crypto.randomUUID(), now=new Date().toISOString();
      database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,?, 'active',?,?)").run(id,institutionId,userId,role,now,now);
      database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,to_role,to_status,created_at) VALUES(?,?,?,?,?,'membership_provisioned',?,'active',?)")
        .run(crypto.randomUUID(),institutionId,id,req.user.id,userId,role,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_MEMBERSHIP_PROVISIONED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,membership:{id,institutionId,institutionName:institution.name,userId,role,status:"active",joinedAt:now}});
    } catch(error){next(error);}
  });

  database.exec("CREATE TABLE IF NOT EXISTS institution_lifecycle (institution_id TEXT PRIMARY KEY REFERENCES institutions(id) ON DELETE CASCADE,status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','offboarded')),reason TEXT,offboarded_by TEXT REFERENCES users(id),offboarded_at TEXT,previous_subscription_status TEXT,previous_plan_key TEXT,previous_features_json TEXT,reactivated_by TEXT REFERENCES users(id),reactivated_at TEXT,updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS institution_lifecycle_memberships (institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,membership_id TEXT NOT NULL,previous_status TEXT NOT NULL,PRIMARY KEY(institution_id,membership_id));");

  app.get("/api/admin/institutions", requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutions=database.prepare(`
        SELECT i.id,i.name,i.created_at AS createdAt,
          (SELECT COUNT(*) FROM institution_memberships m WHERE m.institution_id=i.id) AS membershipCount,
          COALESCE(l.status,'active') AS lifecycleStatus,l.reason AS offboardingReason,
          l.offboarded_at AS offboardedAt,l.reactivated_at AS reactivatedAt
        FROM institutions i LEFT JOIN institution_lifecycle l ON l.institution_id=i.id
        ORDER BY i.name COLLATE NOCASE LIMIT 200
      `).all();
      const memberships=database.prepare(`
        SELECT m.id,m.institution_id AS institutionId,m.user_id AS userId,u.email,
          m.role,m.status,m.created_at AS joinedAt,m.updated_at AS updatedAt
        FROM institution_memberships m INNER JOIN users u ON u.id=m.user_id
        WHERE m.role='institution_admin'
        ORDER BY m.institution_id,m.created_at DESC LIMIT 200
      `).all();
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,institutions,memberships});
    } catch(error){next(error);}
  });
  app.post("/api/admin/institutions/:institutionId/offboard", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"").trim(),reason=String(req.body?.reason||"").trim().slice(0,500),confirmation=String(req.body?.confirmationName||"").trim();
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if(!institution) return res.status(404).json({success:false,message:"Institution was not found."});
      if(confirmation!==institution.name) return res.status(400).json({success:false,code:"INSTITUTION_NAME_CONFIRMATION_REQUIRED",message:"Type the exact institution name to confirm offboarding."});
      if(reason.length<10) return res.status(400).json({success:false,message:"Enter an offboarding reason of at least 10 characters."});
      if(database.prepare("SELECT status FROM institution_lifecycle WHERE institution_id=?").get(institutionId)?.status==="offboarded") return res.status(409).json({success:false,message:"This institution is already offboarded."});
      const now=new Date().toISOString(),subscription=database.prepare("SELECT status,plan_key,features_json FROM institution_subscriptions WHERE institution_id=?").get(institutionId);
      const exists=(table)=>Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(table));
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("INSERT OR REPLACE INTO institution_lifecycle_memberships(institution_id,membership_id,previous_status) SELECT ?,id,status FROM institution_memberships WHERE institution_id=? AND status='active'").run(institutionId,institutionId);
        database.prepare("INSERT INTO institution_lifecycle(institution_id,status,reason,offboarded_by,offboarded_at,previous_subscription_status,previous_plan_key,previous_features_json,updated_at) VALUES(?,'offboarded',?,?,?,?,?,?,?) ON CONFLICT(institution_id) DO UPDATE SET status='offboarded',reason=excluded.reason,offboarded_by=excluded.offboarded_by,offboarded_at=excluded.offboarded_at,previous_subscription_status=excluded.previous_subscription_status,previous_plan_key=excluded.previous_plan_key,previous_features_json=excluded.previous_features_json,updated_at=excluded.updated_at").run(institutionId,reason,req.user.id,now,subscription?.status||null,subscription?.plan_key||null,subscription?.features_json||null,now);
        database.prepare("UPDATE institution_memberships SET status='suspended',updated_at=? WHERE institution_id=? AND status='active'").run(now,institutionId);
        database.prepare("UPDATE institution_subscriptions SET status='suspended',updated_by=?,updated_at=? WHERE institution_id=?").run(req.user.id,now,institutionId);
        database.prepare("UPDATE institution_staff_invitations SET revoked_at=? WHERE institution_id=? AND accepted_at IS NULL AND revoked_at IS NULL").run(now,institutionId);
        if(exists("institution_parent_links")) database.prepare("UPDATE institution_parent_links SET status='revoked',revoked_at=? WHERE institution_id=? AND status='active'").run(now,institutionId);
        if(exists("institution_review_submissions")) database.prepare("UPDATE institution_review_submissions SET file_access_consented_at=NULL,file_access_consent_version=NULL,file_access_expires_at=NULL,updated_at=? WHERE institution_id=? AND file_access_consented_at IS NOT NULL").run(now,institutionId);
        if(exists("institution_attendance_sessions")) database.prepare("UPDATE institution_attendance_sessions SET status='closed',closed_at=? WHERE institution_id=? AND status='open'").run(now,institutionId);
        database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,from_status,to_status,created_at) SELECT lower(hex(randomblob(16))),m.institution_id,m.id,?,m.user_id,'institution_offboarded','active','suspended',? FROM institution_memberships m JOIN institution_lifecycle_memberships s ON s.institution_id=m.institution_id AND s.membership_id=m.id WHERE m.institution_id=?").run(req.user.id,now,institutionId);
        database.exec("COMMIT");
      } catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_OFFBOARDED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,institution:{id:institutionId,status:"offboarded",offboardedAt:now,retention:"Records retained; no automatic deletion."}});
    }catch(error){next(error);}
  });
  app.post("/api/admin/institutions/:institutionId/reactivate", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||"").trim(),confirmation=String(req.body?.confirmationName||"").trim();
      const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
      if(!institution) return res.status(404).json({success:false,message:"Institution was not found."});
      if(confirmation!==institution.name) return res.status(400).json({success:false,code:"INSTITUTION_NAME_CONFIRMATION_REQUIRED",message:"Type the exact institution name to confirm reactivation."});
      const lifecycle=database.prepare("SELECT * FROM institution_lifecycle WHERE institution_id=?").get(institutionId);
      if(!lifecycle||lifecycle.status!=="offboarded") return res.status(409).json({success:false,message:"This institution is not offboarded."});
      const now=new Date().toISOString();
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("UPDATE institution_memberships SET status='active',updated_at=? WHERE institution_id=? AND id IN (SELECT membership_id FROM institution_lifecycle_memberships WHERE institution_id=? AND previous_status='active')").run(now,institutionId,institutionId);
        if(lifecycle.previous_subscription_status) database.prepare("UPDATE institution_subscriptions SET status=?,plan_key=COALESCE(?,plan_key),features_json=COALESCE(?,features_json),updated_by=?,updated_at=? WHERE institution_id=?").run(lifecycle.previous_subscription_status,lifecycle.previous_plan_key,lifecycle.previous_features_json,req.user.id,now,institutionId);
        database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,from_status,to_status,created_at) SELECT lower(hex(randomblob(16))),m.institution_id,m.id,?,m.user_id,'institution_reactivated','suspended','active',? FROM institution_memberships m JOIN institution_lifecycle_memberships s ON s.institution_id=m.institution_id AND s.membership_id=m.id WHERE m.institution_id=?").run(req.user.id,now,institutionId);
        database.prepare("UPDATE institution_lifecycle SET status='active',reactivated_by=?,reactivated_at=?,updated_at=? WHERE institution_id=?").run(req.user.id,now,now,institutionId);
        database.prepare("DELETE FROM institution_lifecycle_memberships WHERE institution_id=?").run(institutionId);
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_REACTIVATED",req);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,institution:{id:institutionId,status:"active",reactivatedAt:now}});
    }catch(error){next(error);}
  });

  app.patch("/api/admin/institutions/:institutionId/memberships/:membershipId", enforceSameOrigin, requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const institutionId=String(req.params.institutionId||""), membershipId=String(req.params.membershipId||"");
      const role=req.body?.role===undefined?null:String(req.body.role), status=req.body?.status===undefined?null:String(req.body.status);
      if(role!==null&&!["student","reviewer","institution_admin","read_only"].includes(role)) return res.status(400).json({success:false,message:"Choose a valid institution role."});
      if(status!==null&&!["active","suspended"].includes(status)) return res.status(400).json({success:false,message:"Membership status must be active or suspended."});
      if(role===null&&status===null) return res.status(400).json({success:false,message:"Provide a role or membership status to update."});
      const current=database.prepare("SELECT id,institution_id,user_id,role,status FROM institution_memberships WHERE id=? AND institution_id=?").get(membershipId,institutionId);
      if(!current) return res.status(404).json({success:false,message:"Institution membership was not found."});
      const nextRole=role||current.role,nextStatus=status||current.status,now=new Date().toISOString();
      if(nextStatus==="active"&&database.prepare("SELECT status FROM institution_lifecycle WHERE institution_id=?").get(institutionId)?.status==="offboarded") return res.status(409).json({success:false,code:"INSTITUTION_OFFBOARDED",message:"Reactivate this institution before restoring memberships."});
      database.prepare("UPDATE institution_memberships SET role=?,status=?,updated_at=? WHERE id=? AND institution_id=?").run(nextRole,nextStatus,now,membershipId,institutionId);
      database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,from_role,to_role,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)")
        .run(crypto.randomUUID(),institutionId,membershipId,req.user.id,current.user_id,"membership_updated",current.role,nextRole,current.status,nextStatus,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_MEMBERSHIP_UPDATED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,membership:{id:membershipId,institutionId,userId:current.user_id,role:nextRole,status:nextStatus,updatedAt:now}});
    } catch(error){next(error);}
  });
  app.get("/api/admin/institutions/:institutionId/audit", requireAuth, requireTrustedInstitutionOperator, (req,res,next) => {
    try {
      const rows=database.prepare(`
        SELECT a.action,a.from_role AS fromRole,a.to_role AS toRole,a.from_status AS fromStatus,
          a.to_status AS toStatus,a.created_at AS createdAt,u.email AS targetEmail
        FROM institution_membership_audit a
        INNER JOIN users u ON u.id=a.target_user_id
        WHERE a.institution_id=? ORDER BY a.created_at DESC LIMIT 200
      `).all(String(req.params.institutionId||""));
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,audit:rows});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/my-review-submissions", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const rows=database.prepare(`
        SELECT s.id,s.institution_id AS institutionId,i.name AS institutionName,s.document_id AS documentId,
          d.original_name AS documentName,d.document_category AS documentCategory,s.purpose,s.status,
          s.encrypted_review_note AS encryptedReviewNote,s.consent_version AS consentVersion,s.consented_at AS consentedAt,s.file_access_consented_at AS fileAccessConsentedAt,s.file_access_consent_version AS fileAccessConsentVersion,s.file_access_expires_at AS fileAccessExpiresAt,s.created_at AS createdAt,s.updated_at AS updatedAt
        FROM institution_review_submissions s
        JOIN institutions i ON i.id=s.institution_id
        JOIN secure_documents d ON d.id=s.document_id AND d.user_id=s.student_user_id
        WHERE s.student_user_id=? ORDER BY s.created_at DESC LIMIT 100
      `).all(req.user.id).filter(row=>hasInstitutionFeature(row.institutionId,"student_submissions"));
      const submissions=rows.map(row=>{let reviewNote="";if(row.encryptedReviewNote){try{reviewNote=String(jsonDecrypt(JSON.parse(row.encryptedReviewNote),key)?.note||"");}catch{}}return {...row,encryptedReviewNote:undefined,reviewNote};});
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,submissions});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/review-submissions", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.body?.institutionId||""), documentId=String(req.body?.documentId||""), purpose=String(req.body?.purpose||"").trim();
      const allowedPurposes = new Set(["College enrollment review","Scholarship application","Hostel admission","Exam registration","Student identity record"]);
      if(req.body?.consent!==true) return res.status(400).json({success:false,message:"Explicit consent is required before submitting a document for review."});
      const fileAccessConsent=req.body?.fileAccessConsent===true;
      if(fileAccessConsent&&req.body?.fileAccessConsentVersion!==COLLEGE_REVIEW_FILE_CONSENT_VERSION) return res.status(400).json({success:false,code:"FILE_ACCESS_CONSENT_VERSION_REQUIRED",message:"Review the document-viewing consent and confirm the current consent version."});
      if(!institutionId||institutionId.length>128||!documentId||documentId.length>128||!allowedPurposes.has(purpose)) return res.status(400).json({success:false,message:"Choose an institution, one of your documents and a purpose up to 160 characters."});
      if(!hasInstitutionFeature(institutionId,"student_submissions")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document submissions are not enabled for this institution's subscription."});
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!membership||membership.status!=="active"||membership.role!=="student") return res.status(403).json({success:false,code:"ACTIVE_STUDENT_MEMBERSHIP_REQUIRED",message:"An active student membership is required."});
      const doc=database.prepare("SELECT id,original_name,document_category FROM secure_documents WHERE id=? AND user_id=? AND deleted_at IS NULL").get(documentId,req.user.id);
      if(!doc) return res.status(404).json({success:false,message:"Document was not found in your active Document Vault."});
      const id=crypto.randomUUID(),now=new Date().toISOString();
      const fileAccessExpiresAt=fileAccessConsent?new Date(Date.now()+COLLEGE_REVIEW_FILE_ACCESS_MS).toISOString():null;
      database.prepare("INSERT INTO institution_review_submissions(id,institution_id,student_user_id,document_id,purpose,status,consented_at,consent_version,file_access_consented_at,file_access_consent_version,file_access_expires_at,created_at,updated_at) VALUES(?,?,?,?,?,'submitted',?,?,?,?,?,?,?)")
        .run(id,institutionId,req.user.id,documentId,purpose,now,COLLEGE_REVIEW_CONSENT_VERSION,fileAccessConsent?now:null,fileAccessConsent?COLLEGE_REVIEW_FILE_CONSENT_VERSION:null,fileAccessExpiresAt,now,now);
      addInstitutionReviewAudit(id,institutionId,req.user.id,"student_submitted",null,"submitted");
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_DOCUMENT_SUBMITTED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,submission:{id,institutionId,documentId,documentName:doc.original_name,documentCategory:doc.document_category,purpose,status:"submitted",consentedAt:now,consentVersion:COLLEGE_REVIEW_CONSENT_VERSION,fileAccessConsentedAt:fileAccessConsent?now:null,fileAccessConsentVersion:fileAccessConsent?COLLEGE_REVIEW_FILE_CONSENT_VERSION:null,fileAccessExpiresAt,createdAt:now}});
    } catch(error){next(error);}
  });
  app.post("/api/institutions/review-submissions/:id/file-access-consent", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const submissionId=String(req.params.id||"");
      const row=database.prepare("SELECT id,institution_id,student_user_id,document_id,status FROM institution_review_submissions WHERE id=? AND student_user_id=?").get(submissionId,req.user.id);
      if(!row) return res.status(404).json({success:false,message:"Review submission was not found."});
      if(req.body?.consent!==true||req.body?.consentVersion!==COLLEGE_REVIEW_FILE_CONSENT_VERSION) return res.status(400).json({success:false,code:"FILE_ACCESS_CONSENT_REQUIRED",message:"Explicit document-viewing consent is required."});
      if(!["submitted","needs_correction","approved"].includes(row.status)) return res.status(409).json({success:false,message:"This submission is closed and cannot receive document-viewing consent."});
      const membership=getInstitutionMembership(req.user.id,row.institution_id);
      if(!membership||membership.status!=="active"||membership.role!=="student") return res.status(403).json({success:false,code:"ACTIVE_STUDENT_MEMBERSHIP_REQUIRED",message:"An active student membership is required."});
      const document=database.prepare("SELECT id FROM secure_documents WHERE id=? AND user_id=? AND deleted_at IS NULL").get(row.document_id,req.user.id);
      if(!document) return res.status(404).json({success:false,message:"The selected Vault document is no longer available."});
      const now=new Date().toISOString(),expiresAt=new Date(Date.now()+COLLEGE_REVIEW_FILE_ACCESS_MS).toISOString();
      database.prepare("UPDATE institution_review_submissions SET file_access_consented_at=?,file_access_consent_version=?,file_access_expires_at=?,updated_at=? WHERE id=? AND student_user_id=?")
        .run(now,COLLEGE_REVIEW_FILE_CONSENT_VERSION,expiresAt,now,row.id,req.user.id);
      addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"student_file_access_consented",row.status,row.status);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,fileAccessConsentedAt:now,fileAccessConsentVersion:COLLEGE_REVIEW_FILE_CONSENT_VERSION,fileAccessExpiresAt:expiresAt});
    } catch(error){next(error);}
  });
  app.delete("/api/institutions/review-submissions/:id/file-access-consent", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const submissionId=String(req.params.id||"");
      const row=database.prepare("SELECT id,institution_id,student_user_id,status,file_access_consented_at FROM institution_review_submissions WHERE id=? AND student_user_id=?").get(submissionId,req.user.id);
      if(!row) return res.status(404).json({success:false,message:"Review submission was not found."});
      if(!row.file_access_consented_at) return res.json({success:true,revoked:false});
      const now=new Date().toISOString();
      database.prepare("UPDATE institution_review_submissions SET file_access_consented_at=NULL,file_access_consent_version=NULL,file_access_expires_at=NULL,updated_at=? WHERE id=? AND student_user_id=?")
        .run(now,row.id,req.user.id);
      addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"student_file_access_revoked",row.status,row.status);
      res.setHeader("Cache-Control","private, no-store");
      return res.json({success:true,revoked:true});
    } catch(error){next(error);}
  });
  const institutionReviewDocumentPreviewLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 12,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, code: "RATE_LIMITED", message: "Too many document preview requests. Try again shortly." }
  });
  app.get("/api/institutions/review-submissions/:id/document", requireAuth, requireMfaProduction, institutionReviewDocumentPreviewLimiter, async (req,res,next) => {
    let auditContext=null;
    try {
      const submissionId=String(req.params.id||"");
      const row=database.prepare("SELECT id,institution_id,student_user_id,document_id,status,file_access_consented_at,file_access_consent_version,file_access_expires_at FROM institution_review_submissions WHERE id=?").get(submissionId);
      if(!row) return res.status(404).json({success:false,message:"Review submission was not found."});
      auditContext=row;
      if(!hasInstitutionFeature(row.institution_id,"student_submissions")) {
        addInstitutionReviewDocumentAccessAudit(req,row,"denied");
        return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document review is not enabled for this institution."});
      }
      const member=getInstitutionMembership(req.user.id,row.institution_id);
      if(!member||member.status!=="active"||!["reviewer","institution_admin","read_only"].includes(member.role)) {
        addInstitutionReviewDocumentAccessAudit(req,row,"denied");
        return res.status(403).json({success:false,message:"An active institution reviewer, administrator or read-only member is required."});
      }
      if(!["submitted","needs_correction","approved"].includes(row.status)) {
        addInstitutionReviewDocumentAccessAudit(req,row,"denied");
        return res.status(403).json({success:false,code:"REVIEW_DOCUMENT_NOT_AVAILABLE",message:"This review is closed and its document is not available."});
      }
      if(!row.file_access_consented_at||row.file_access_consent_version!==COLLEGE_REVIEW_FILE_CONSENT_VERSION) {
        addInstitutionReviewDocumentAccessAudit(req,row,"denied");
        return res.status(403).json({success:false,code:"STUDENT_FILE_ACCESS_NOT_CONSENTED",message:"The student has not authorized the institution to view this document."});
      }
      const now=Date.now(),expiresAt=Date.parse(row.file_access_expires_at||"");
      if(!Number.isFinite(expiresAt)||expiresAt<=now) {
        addInstitutionReviewDocumentAccessAudit(req,row,"expired");
        return res.status(403).json({success:false,code:"STUDENT_FILE_ACCESS_EXPIRED",message:"The student's 30-day document-viewing authorization has expired."});
      }
      const studentMembership=database.prepare("SELECT status FROM institution_memberships WHERE institution_id=? AND user_id=? AND role='student'").get(row.institution_id,row.student_user_id);
      if(!studentMembership||studentMembership.status!=="active") {
        addInstitutionReviewDocumentAccessAudit(req,row,"denied");
        return res.status(403).json({success:false,code:"STUDENT_INSTITUTION_ACCESS_INACTIVE",message:"The student's institution access is no longer active."});
      }
      enforceShareRateLimit(database,req,req.user.id);
      const document=database.prepare("SELECT id,user_id,original_name,mime_type,size_bytes,encrypted_path FROM secure_documents WHERE id=? AND user_id=? AND deleted_at IS NULL").get(row.document_id,row.student_user_id);
      if(!document) {
        addInstitutionReviewDocumentAccessAudit(req,row,"not_found");
        return res.status(404).json({success:false,message:"The student's selected Vault document is no longer available."});
      }
      let encryptedText;
      try { encryptedText = await readEncryptedDocument(document.encrypted_path); }
      catch (error) {
        if (error?.code === "DOCUMENT_STORAGE_NOT_FOUND") {
          addInstitutionReviewDocumentAccessAudit(req,row,"not_found");
          return res.status(404).json({success:false,message:"The student's selected Vault document is no longer available."});
        }
        throw error;
      }
      const encrypted=JSON.parse(encryptedText);
      const buffer=decryptBuffer(encrypted,key);
      if(buffer.length!==Number(document.size_bytes)||buffer.length===0||buffer.length>MAX_DOCUMENT_BYTES||!ALLOWED_MIME.has(document.mime_type)) {
        addInstitutionReviewDocumentAccessAudit(req,row,"error");
        return res.status(422).json({success:false,message:"The stored document failed its integrity checks."});
      }
      const actual=await fileTypeFromBuffer(buffer);
      if(!actual||actual.mime!==document.mime_type||!ALLOWED_MIME.has(actual.mime)) {
        addInstitutionReviewDocumentAccessAudit(req,row,"error");
        return res.status(422).json({success:false,message:"The document content does not match its stored file type."});
      }
      addInstitutionReviewDocumentAccessAudit(req,row,"success");
      addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"document_previewed",row.status,row.status);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_REVIEW_DOCUMENT_VIEWED",req);
      res.setHeader("Cache-Control","private, no-store, max-age=0");
      res.setHeader("Pragma","no-cache");
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Content-Security-Policy","sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      res.setHeader("Content-Disposition",`inline; filename="${safeFilename(document.original_name)}"`);
      res.type(document.mime_type);
      return res.status(200).send(buffer);
    } catch(error) {
      if(auditContext) { try { addInstitutionReviewDocumentAccessAudit(req,auditContext,"error"); } catch {} }
      next(error);
    }
  });

  app.delete("/api/institutions/review-submissions/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id,status,file_access_consented_at FROM institution_review_submissions WHERE id=?").get(String(req.params.id||""));
      if(!row||row.student_user_id!==req.user.id) return res.status(404).json({success:false,message:"Review submission was not found."});
      if(!hasInstitutionFeature(row.institution_id,"student_submissions")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document submissions are not enabled for this institution's subscription."});
      if(!["submitted","needs_correction"].includes(row.status)) return res.status(409).json({success:false,message:"This review can no longer be withdrawn."});
      const now=new Date().toISOString();
      database.prepare("UPDATE institution_review_submissions SET status='withdrawn',file_access_consented_at=NULL,file_access_consent_version=NULL,file_access_expires_at=NULL,updated_at=? WHERE id=? AND student_user_id=?").run(now,row.id,req.user.id);
      if(row.file_access_consented_at) addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"student_file_access_revoked",row.status,row.status);
      addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"student_withdrew",row.status,"withdrawn");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status:"withdrawn"});
    } catch(error){next(error);}
  });
  app.get("/api/institutions/review-queue", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const memberships=database.prepare("SELECT institution_id FROM institution_memberships WHERE user_id=? AND status='active' AND role IN ('reviewer','institution_admin','read_only')").all(req.user.id);
      const ids=memberships.map(row=>row.institution_id);
      if(!ids.length) return res.status(403).json({success:false,code:"REVIEWER_MEMBERSHIP_REQUIRED",message:"An active reviewer, institution administrator or read-only membership is required."});
      const requested=String(req.query.institutionId||"");
      if(requested&&!ids.includes(requested)) return res.status(403).json({success:false,message:"You do not have access to this institution."});
      const visible=(requested?[requested]:ids).filter(id=>hasInstitutionFeature(id,"student_submissions"));
      if(!visible.length) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document submissions are not enabled for your institution subscription."});
      const placeholders=visible.map(()=>"?").join(",");
      const rows=database.prepare(`
        SELECT s.id,s.institution_id AS institutionId,i.name AS institutionName,s.student_user_id AS studentUserId,
          s.document_id AS documentId,d.original_name AS documentName,d.document_category AS documentCategory,
          d.size_bytes AS documentSizeBytes,s.purpose,s.status,s.file_access_consented_at AS fileAccessConsentedAt,s.file_access_consent_version AS fileAccessConsentVersion,s.file_access_expires_at AS fileAccessExpiresAt,s.created_at AS createdAt,s.updated_at AS updatedAt,
          s.encrypted_review_note AS encryptedReviewNote
        FROM institution_review_submissions s JOIN institutions i ON i.id=s.institution_id
        JOIN secure_documents d ON d.id=s.document_id AND d.user_id=s.student_user_id
        WHERE s.institution_id IN (${placeholders}) AND s.status<>'withdrawn'
        ORDER BY s.created_at DESC LIMIT 100
      `).all(...visible);
      const submissions=rows.map(row=>{let reviewNote="";if(row.encryptedReviewNote){try{reviewNote=String(jsonDecrypt(JSON.parse(row.encryptedReviewNote),key)?.note||"");}catch{}}addInstitutionReviewAudit(row.id,row.institutionId,req.user.id,"review_queue_viewed",row.status,row.status);return {...row,encryptedReviewNote:undefined,reviewNote};});
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,submissions});
    } catch(error){next(error);}
  });
  app.patch("/api/institutions/review-submissions/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,status FROM institution_review_submissions WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Review submission was not found."});
      if(!hasInstitutionFeature(row.institution_id,"student_submissions")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document submissions are not enabled for this institution's subscription."});
      const membership=getInstitutionMembership(req.user.id,row.institution_id);
      if(!membership||membership.status!=="active"||!["reviewer","institution_admin"].includes(membership.role)) return res.status(403).json({success:false,code:"REVIEW_ACTION_FORBIDDEN",message:"An active reviewer or institution administrator membership is required."});
      const status=String(req.body?.status||""),note=String(req.body?.reviewNote||"").trim();
      if(!["needs_correction","approved","rejected"].includes(status)||note.length>500) return res.status(400).json({success:false,message:"Choose a valid outcome and keep the note within 500 characters."});
      if(["withdrawn","approved","rejected"].includes(row.status)) return res.status(409).json({success:false,message:"This submission is already closed."});
      const encryptedNote=note?JSON.stringify(jsonEncrypt({note},key)):null,now=new Date().toISOString();
      database.prepare("UPDATE institution_review_submissions SET status=?,encrypted_review_note=?,reviewed_by=?,file_access_consented_at=CASE WHEN ? THEN NULL ELSE file_access_consented_at END,file_access_consent_version=CASE WHEN ? THEN NULL ELSE file_access_consent_version END,file_access_expires_at=CASE WHEN ? THEN NULL ELSE file_access_expires_at END,updated_at=? WHERE id=?").run(status,encryptedNote,req.user.id,status==="rejected"?1:0,status==="rejected"?1:0,status==="rejected"?1:0,now,row.id);
      if(status==="rejected") addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"reviewer_revoked_file_access",row.status,row.status);
      addInstitutionReviewAudit(row.id,row.institution_id,req.user.id,"review_status_changed",row.status,status);
      if(typeof logEvent==="function") logEvent(req.user.id,"INSTITUTION_REVIEW_STATUS_CHANGED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,submission:{id:row.id,status,reviewNote:note,updatedAt:now}});
    } catch(error){next(error);}
  });
  app.get("/api/institutions/review-submissions/:id/audit", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id FROM institution_review_submissions WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Review submission was not found."});
      if(!hasInstitutionFeature(row.institution_id,"student_submissions")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Student document submissions are not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,row.institution_id),student=row.student_user_id===req.user.id;
      if(!student&&(!member||member.status!=="active"||!["reviewer","institution_admin","read_only"].includes(member.role))) return res.status(403).json({success:false,message:"You do not have access to this review history."});
      const audit=database.prepare(`
        SELECT a.action,a.from_status AS fromStatus,a.to_status AS toStatus,
          a.created_at AS createdAt,u.email AS actorEmail
        FROM institution_review_audit a INNER JOIN users u ON u.id=a.actor_user_id
        WHERE a.submission_id=? ORDER BY a.created_at ASC LIMIT 200
      `).all(row.id);
      const documentAccess=database.prepare(`
        SELECT a.outcome,a.created_at AS createdAt,u.email AS actorEmail
        FROM institution_review_document_access_audit a INNER JOIN users u ON u.id=a.actor_user_id
        WHERE a.submission_id=? ORDER BY a.created_at ASC LIMIT 200
      `).all(row.id);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,audit,documentAccess});
    } catch(error){next(error);}
  });

  // HOSTEL ADMISSIONS — institution-scoped student applications and reviewer decisions.
  function addHostelAudit(applicationId, institutionId, actorUserId, action, fromStatus = null, toStatus = null) {
    database.prepare("INSERT INTO hostel_application_audit(id,application_id,institution_id,actor_user_id,action,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(), applicationId, institutionId, actorUserId, action, fromStatus, toStatus, new Date().toISOString());
  }

  app.post("/api/institutions/hostel-applications", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.body?.institutionId||"");
      if(!hasInstitutionFeature(institutionId,"hostel")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Hostel management is not enabled for this institution's subscription."});
      if(req.body?.consent!==true) return res.status(400).json({success:false,message:"Explicit consent is required before submitting a hostel application."});
      const academicYear=String(req.body?.academicYear||"").trim();
      const stayType=String(req.body?.stayType||"");
      const roomPreference=String(req.body?.roomPreference||"no_preference");
      const studentNote=String(req.body?.studentNote||"").trim();
      if(!institutionId||institutionId.length>128||!/^20\d{2}-20\d{2}$/.test(academicYear)||
        !["new_admission","renewal"].includes(stayType)||!["no_preference","single","shared"].includes(roomPreference)||studentNote.length>500) {
        return res.status(400).json({success:false,message:"Check the academic year, stay type, room preference and note."});
      }
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!membership||membership.status!=="active"||membership.role!=="student") return res.status(403).json({success:false,code:"ACTIVE_STUDENT_MEMBERSHIP_REQUIRED",message:"An active student membership is required."});
      const duplicate=database.prepare("SELECT id FROM hostel_applications WHERE institution_id=? AND student_user_id=? AND academic_year=? AND status<>'withdrawn' LIMIT 1").get(institutionId,req.user.id,academicYear);
      if(duplicate) return res.status(409).json({success:false,message:"You already have a hostel application for this academic year."});
      const id=crypto.randomUUID(),now=new Date().toISOString();
      database.prepare("INSERT INTO hostel_applications(id,institution_id,student_user_id,academic_year,stay_type,room_preference,student_note,consented_at,consent_version,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'submitted',?,?)")
        .run(id,institutionId,req.user.id,academicYear,stayType,roomPreference,studentNote||null,now,"hostel-application-v1",now,now);
      addHostelAudit(id,institutionId,req.user.id,"student_applied",null,"submitted");
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_APPLICATION_SUBMITTED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,application:{id,institutionId,academicYear,stayType,roomPreference,status:"submitted",createdAt:now,updatedAt:now}});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/my-hostel-applications", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const rows=database.prepare(`
        SELECT h.id,h.institution_id AS institutionId,i.name AS institutionName,h.academic_year AS academicYear,
          h.stay_type AS stayType,h.room_preference AS roomPreference,h.student_note AS studentNote,h.status,
          h.encrypted_review_note AS encryptedReviewNote,h.consented_at AS consentedAt,h.consent_version AS consentVersion,
          h.created_at AS createdAt,h.updated_at AS updatedAt,
          a.id AS allocationId,a.bed_label AS bedLabel,a.academic_year AS allocationAcademicYear,
          a.status AS allocationStatus,a.checked_in_at AS checkedInAt,a.checked_out_at AS checkedOutAt,
          CASE WHEN a.status='released' THEN a.updated_at ELSE NULL END AS releasedAt,
          r.room_number AS roomNumber,r.room_type AS roomType,b.name AS buildingName
        FROM hostel_applications h JOIN institutions i ON i.id=h.institution_id
        LEFT JOIN hostel_bed_allocations a ON a.id=(SELECT latest.id FROM hostel_bed_allocations latest WHERE latest.application_id=h.id ORDER BY latest.updated_at DESC,latest.created_at DESC LIMIT 1)
        LEFT JOIN hostel_rooms r ON r.id=a.room_id
        LEFT JOIN hostel_buildings b ON b.id=r.building_id
        WHERE h.student_user_id=? ORDER BY h.created_at DESC LIMIT 100
      `).all(req.user.id).filter(row=>hasInstitutionFeature(row.institutionId,"hostel"));
      const applications=rows.map(row=>{let reviewNote="";if(row.encryptedReviewNote){try{reviewNote=String(jsonDecrypt(JSON.parse(row.encryptedReviewNote),key)?.note||"");}catch{}}return {...row,encryptedReviewNote:undefined,reviewNote};});
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,applications});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/hostel-review-queue", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const memberships=database.prepare("SELECT m.institution_id FROM institution_memberships m WHERE m.user_id=? AND m.status='active' AND (m.role IN ('reviewer','institution_admin','read_only') OR EXISTS (SELECT 1 FROM institution_membership_role_grants g WHERE g.membership_id=m.id AND g.role='warden'))").all(req.user.id);
      const ids=memberships.map(row=>row.institution_id);
      if(!ids.length) return res.status(403).json({success:false,code:"REVIEWER_MEMBERSHIP_REQUIRED",message:"An active reviewer, institution administrator or read-only membership is required."});
      const requested=String(req.query.institutionId||"");
      if(requested&&!ids.includes(requested)) return res.status(403).json({success:false,message:"You do not have access to this institution."});
      if(requested&&!hasInstitutionFeature(requested,"hostel")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Hostel management is not enabled for this institution's subscription."});
      const visible=(requested?[requested]:ids).filter(id=>hasInstitutionFeature(id,"hostel"));
      if(!visible.length) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Hostel management is not enabled for your institution subscription."});
      const placeholders=visible.map(()=>"?").join(",");
      const rows=database.prepare(`
        SELECT h.id,h.institution_id AS institutionId,i.name AS institutionName,h.student_user_id AS studentUserId,
          h.academic_year AS academicYear,h.stay_type AS stayType,h.room_preference AS roomPreference,
          h.student_note AS studentNote,h.status,h.encrypted_review_note AS encryptedReviewNote,
          h.created_at AS createdAt,h.updated_at AS updatedAt,
          a.id AS allocationId,a.bed_label AS bedLabel,a.academic_year AS allocationAcademicYear,
          r.room_number AS roomNumber,r.room_type AS roomType,b.name AS buildingName
        FROM hostel_applications h JOIN institutions i ON i.id=h.institution_id
        LEFT JOIN hostel_bed_allocations a ON a.application_id=h.id AND a.status='allocated'
        LEFT JOIN hostel_rooms r ON r.id=a.room_id
        LEFT JOIN hostel_buildings b ON b.id=r.building_id
        WHERE h.institution_id IN (${placeholders}) AND h.status<>'withdrawn'
        ORDER BY h.created_at DESC LIMIT 100
      `).all(...visible);
      const applications=rows.map(row=>{let reviewNote="";if(row.encryptedReviewNote){try{reviewNote=String(jsonDecrypt(JSON.parse(row.encryptedReviewNote),key)?.note||"");}catch{}}addHostelAudit(row.id,row.institutionId,req.user.id,"review_queue_viewed",row.status,row.status);return {...row,encryptedReviewNote:undefined,reviewNote};});
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,applications});
    } catch(error){next(error);}
  });

  app.patch("/api/institutions/hostel-applications/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,status FROM hostel_applications WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Hostel application was not found."});
      const membership=getHostelMembership(req,row.institution_id,["reviewer","institution_admin","warden"]);
      if(!membership) return res.status(403).json({success:false,code:"HOSTEL_REVIEW_FORBIDDEN",message:"An active reviewer, institution administrator or warden membership is required."});
      const status=String(req.body?.status||""),note=String(req.body?.reviewNote||"").trim();
      if(!["needs_correction","approved","rejected"].includes(status)||note.length>500) return res.status(400).json({success:false,message:"Choose a valid review outcome and keep the note within 500 characters."});
      if(["withdrawn","approved","rejected"].includes(row.status)) return res.status(409).json({success:false,message:"This hostel application is already closed."});
      const encryptedNote=note?JSON.stringify(jsonEncrypt({note},key)):null,now=new Date().toISOString();
      database.prepare("UPDATE hostel_applications SET status=?,encrypted_review_note=?,reviewed_by=?,updated_at=? WHERE id=?").run(status,encryptedNote,req.user.id,now,row.id);
      addHostelAudit(row.id,row.institution_id,req.user.id,"hostel_review_status_changed",row.status,status);
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_APPLICATION_REVIEWED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,application:{id:row.id,status,reviewNote:note,updatedAt:now}});
    } catch(error){next(error);}
  });


  // HOSTEL INVENTORY — institution-scoped buildings, rooms and capacity-aware bed allotments.
  function getHostelMembership(req, institutionId, allowed = ["reviewer","institution_admin","warden","read_only","student"]) {
    const membership=getInstitutionMembership(req.user.id,institutionId);
    if(!membership||membership.status!=="active"||!hasInstitutionFeature(institutionId,"hostel")) return null;
    if(allowed.includes(membership.role)) return membership;
    if(allowed.includes("warden")&&hasInstitutionRole(membership,"warden")) return {...membership,role:"warden"};
    return null;
  }

  app.get("/api/institutions/hostel-inventory", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const memberships=database.prepare("SELECT institution_id,role FROM institution_memberships WHERE user_id=? AND status='active'").all(req.user.id);
      const ids=memberships.map(row=>row.institution_id);
      if(!ids.length) return res.status(403).json({success:false,message:"An active institution membership is required."});
      const requested=String(req.query.institutionId||"");
      if(requested&&!ids.includes(requested)) return res.status(403).json({success:false,message:"You do not have access to this institution."});
      if(requested&&!hasInstitutionFeature(requested,"hostel")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Hostel management is not enabled for this institution's subscription."});
      const visible=(requested?[requested]:ids).filter(id=>hasInstitutionFeature(id,"hostel"));
      if(!visible.length) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Hostel management is not enabled for your institution subscription."});
      const marks=visible.map(()=>"?").join(",");
      const requestedYear=String(req.query.academicYear||"");
      const academicYear=/^20\d{2}-20\d{2}$/.test(requestedYear)?requestedYear:`${new Date().getFullYear()}-${new Date().getFullYear()+1}`;
      const buildings=database.prepare(`SELECT id,institution_id AS institutionId,name FROM hostel_buildings WHERE institution_id IN (${marks}) ORDER BY name`).all(...visible);
      const rooms=database.prepare(`
        SELECT r.id,r.institution_id AS institutionId,r.building_id AS buildingId,b.name AS buildingName,
          r.room_number AS roomNumber,r.room_type AS roomType,r.capacity,r.status,
          r.manual_occupied_beds AS manualOccupiedBeds,
          (SELECT COUNT(*) FROM hostel_bed_allocations a WHERE a.room_id=r.id AND a.academic_year=? AND a.status='allocated') AS allocatedBeds
        FROM hostel_rooms r JOIN hostel_buildings b ON b.id=r.building_id
        WHERE r.institution_id IN (${marks}) ORDER BY b.name,r.room_number
      `).all(academicYear,...visible).map(room=>({...room,occupiedBeds:room.manualOccupiedBeds+room.allocatedBeds,availableBeds:Math.max(0,room.capacity-room.manualOccupiedBeds-room.allocatedBeds)}));
      const occupancyAudit=database.prepare(`
        SELECT a.id,a.room_id AS roomId,b.name AS buildingName,r.room_number AS roomNumber,
          a.actor_user_id AS actorUserId,a.previous_manual_occupied_beds AS previousManualOccupiedBeds,
          a.new_manual_occupied_beds AS newManualOccupiedBeds,a.created_at AS createdAt
        FROM hostel_room_occupancy_audit a
        JOIN hostel_rooms r ON r.id=a.room_id
        JOIN hostel_buildings b ON b.id=r.building_id
        WHERE a.institution_id IN (${marks})
        ORDER BY a.created_at DESC LIMIT 100
      `).all(...visible);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,buildings,rooms,occupancyAudit});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-buildings", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.body?.institutionId||""),name=String(req.body?.name||"").trim();
      const member=getHostelMembership(req,institutionId,["institution_admin","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active institution administrator is required to manage hostel buildings."});
      if(name.length<2||name.length>80) return res.status(400).json({success:false,message:"Building name must be 2–80 characters."});
      const id=crypto.randomUUID(),now=new Date().toISOString();
      database.prepare("INSERT INTO hostel_buildings(id,institution_id,name,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?)").run(id,institutionId,name,req.user.id,now,now);
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,building:{id,institutionId,name}});
    } catch(error){if(String(error?.code||"").includes("CONSTRAINT")) return res.status(409).json({success:false,message:"A building with this name already exists."});next(error);}
  });

  app.post("/api/institutions/hostel-rooms", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.body?.institutionId||""),buildingId=String(req.body?.buildingId||"");
      const roomNumber=String(req.body?.roomNumber||"").trim(),roomType=String(req.body?.roomType||"shared");
      const capacity=Number(req.body?.capacity),manualOccupiedBeds=Number(req.body?.manualOccupiedBeds ?? 0);
      const member=getHostelMembership(req,institutionId,["institution_admin","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active institution administrator is required to manage hostel rooms."});
      const building=database.prepare("SELECT id FROM hostel_buildings WHERE id=? AND institution_id=?").get(buildingId,institutionId);
      if(!building) return res.status(404).json({success:false,message:"Select a building belonging to this institution."});
      if(!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,19}$/.test(roomNumber)||!["single","shared","dormitory"].includes(roomType)||!Number.isInteger(capacity)||capacity<1||capacity>12||!Number.isInteger(manualOccupiedBeds)||manualOccupiedBeds<0||manualOccupiedBeds>capacity) {
        return res.status(400).json({success:false,message:"Enter a valid room number, room type and capacity (1–12 beds)."});
      }
      const id=crypto.randomUUID(),now=new Date().toISOString();
      database.prepare("INSERT INTO hostel_rooms(id,institution_id,building_id,room_number,room_type,capacity,manual_occupied_beds,status,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?)")
        .run(id,institutionId,buildingId,roomNumber,roomType,capacity,manualOccupiedBeds,now,now);
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,room:{id,institutionId,buildingId,roomNumber,roomType,capacity,manualOccupiedBeds,status:"active"}});
    } catch(error){
      const code=String(error?.code||"");
      const message=String(error?.message||"");
      if(code.includes("CONSTRAINT") || /UNIQUE constraint failed:\s*hostel_rooms\.building_id,\s*hostel_rooms\.room_number/i.test(message)) {
        return res.status(409).json({success:false,message:"That room number already exists in this building."});
      }
      next(error);
    }
  });

  app.delete("/api/institutions/hostel-buildings/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const id=String(req.params.id||"");
      const building=database.prepare("SELECT id,institution_id FROM hostel_buildings WHERE id=?").get(id);
      if(!building) return res.status(404).json({success:false,message:"Hostel building was not found."});
      if(!getHostelMembership(req,building.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator or Warden is required."});
      const roomCount=database.prepare("SELECT COUNT(*) AS count FROM hostel_rooms WHERE building_id=?").get(id).count;
      if(roomCount>0) return res.status(409).json({success:false,code:"BUILDING_HAS_ROOMS",roomCount,message:"Delete the rooms in this building first. Rooms with allocations or related records are protected."});
      database.prepare("DELETE FROM hostel_buildings WHERE id=? AND institution_id=?").run(id,building.institution_id);
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_BUILDING_DELETED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,deleted:true});
    } catch(error){next(error);}
  });

  app.delete("/api/institutions/hostel-rooms/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const id=String(req.params.id||"");
      const room=database.prepare("SELECT id,institution_id FROM hostel_rooms WHERE id=?").get(id);
      if(!room) return res.status(404).json({success:false,message:"Hostel room was not found."});
      if(!getHostelMembership(req,room.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator or Warden is required."});
      const allocations=database.prepare("SELECT COUNT(*) AS count FROM hostel_bed_allocations WHERE room_id=?").get(id).count;
      if(allocations>0) return res.status(409).json({success:false,code:"ROOM_HAS_ALLOCATIONS",allocationCount:allocations,message:"This room has allocation history. Release or remove linked test allocations first; no allocation or fee/payment history was deleted."});
      database.exec("BEGIN IMMEDIATE");
      try {
        database.prepare("DELETE FROM hostel_room_occupancy_audit WHERE room_id=? AND institution_id=?").run(id,room.institution_id);
        database.prepare("DELETE FROM hostel_rooms WHERE id=? AND institution_id=?").run(id,room.institution_id);
        database.exec("COMMIT");
      } catch(error) {
        try { database.exec("ROLLBACK"); } catch {}
        throw error;
      }
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_ROOM_DELETED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,deleted:true});
    } catch(error){next(error);}
  });

  app.delete("/api/institutions/hostel-rooms/:id/occupancy-history", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const id=String(req.params.id||"");
      const room=database.prepare("SELECT id,institution_id FROM hostel_rooms WHERE id=?").get(id);
      if(!room) return res.status(404).json({success:false,message:"Hostel room was not found."});
      if(!getHostelMembership(req,room.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator or Warden is required."});
      const result=database.prepare("DELETE FROM hostel_room_occupancy_audit WHERE room_id=? AND institution_id=?").run(id,room.institution_id);
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_OCCUPANCY_HISTORY_CLEARED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,deletedCount:result.changes});
    } catch(error){next(error);}
  });

  app.patch("/api/institutions/hostel-buildings/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const id=String(req.params.id||""),name=String(req.body?.name||"").trim();
      const building=database.prepare("SELECT id,institution_id FROM hostel_buildings WHERE id=?").get(id);
      if(!building) return res.status(404).json({success:false,message:"Hostel building was not found."});
      if(!getHostelMembership(req,building.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator or Warden is required."});
      if(name.length<2||name.length>80) return res.status(400).json({success:false,message:"Building name must be 2–80 characters."});
      database.prepare("UPDATE hostel_buildings SET name=?,updated_at=? WHERE id=?").run(name,new Date().toISOString(),id);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,building:{id,name}});
    } catch(error){if(String(error?.code||"").includes("CONSTRAINT")) return res.status(409).json({success:false,message:"A building with this name already exists."});next(error);}
  });

  app.patch("/api/institutions/hostel-rooms/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const id=String(req.params.id||""),room=database.prepare("SELECT id,institution_id,capacity,manual_occupied_beds AS manualOccupiedBeds FROM hostel_rooms WHERE id=?").get(id);
      if(!room) return res.status(404).json({success:false,message:"Hostel room was not found."});
      if(!getHostelMembership(req,room.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator or Warden is required."});
      const roomNumber=String(req.body?.roomNumber||"").trim(),roomType=String(req.body?.roomType||"");
      const capacity=Number(req.body?.capacity);
      if(!/^[A-Za-z0-9][A-Za-z0-9 ._-]{0,19}$/.test(roomNumber)||!["single","shared","dormitory"].includes(roomType)||!Number.isInteger(capacity)||capacity<1||capacity>12) return res.status(400).json({success:false,message:"Enter a valid room number, room type and capacity (1–12 beds)."});
      const allocated=database.prepare("SELECT COUNT(*) AS count FROM hostel_bed_allocations WHERE room_id=? AND status='allocated'").get(id).count;
      if(capacity<room.manualOccupiedBeds+allocated) return res.status(409).json({success:false,message:"Room capacity cannot be lower than its occupied and allocated beds."});
      database.prepare("UPDATE hostel_rooms SET room_number=?,room_type=?,capacity=?,updated_at=? WHERE id=?").run(roomNumber,roomType,capacity,new Date().toISOString(),id);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,room:{id,roomNumber,roomType,capacity}});
    } catch(error){if(String(error?.code||"").includes("CONSTRAINT")) return res.status(409).json({success:false,message:"That room number already exists in this building."});next(error);}
  });

  app.patch("/api/institutions/hostel-rooms/:id/occupancy", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const roomId=String(req.params.id||""),manualOccupiedBeds=Number(req.body?.manualOccupiedBeds);
      const room=database.prepare("SELECT id,institution_id,capacity,manual_occupied_beds AS manualOccupiedBeds FROM hostel_rooms WHERE id=?").get(roomId);
      if(!room) return res.status(404).json({success:false,message:"Hostel room was not found."});
      const member=getHostelMembership(req,room.institution_id,["institution_admin","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active institution administrator (warden) is required to update room occupancy."});
      if(!Number.isInteger(manualOccupiedBeds)||manualOccupiedBeds<0||manualOccupiedBeds>room.capacity) return res.status(400).json({success:false,message:"Enter a whole number of occupied beds between 0 and the room capacity."});
      const academicYear=String(req.body?.academicYear||"");
      if(!/^20\d{2}-20\d{2}$/.test(academicYear)) return res.status(400).json({success:false,message:"Choose a valid academic year before updating occupancy."});
      const allocated=database.prepare("SELECT COUNT(*) AS count FROM hostel_bed_allocations WHERE room_id=? AND status='allocated' AND academic_year=?").get(roomId,academicYear).count;
      if(manualOccupiedBeds+allocated>room.capacity) return res.status(409).json({success:false,message:"Manual occupied beds plus SecureID bed allocations cannot exceed room capacity."});
      const now=new Date().toISOString();
      database.prepare("UPDATE hostel_rooms SET manual_occupied_beds=?,updated_at=? WHERE id=?").run(manualOccupiedBeds,now,roomId);
      database.prepare("INSERT INTO hostel_room_occupancy_audit(id,room_id,institution_id,actor_user_id,previous_manual_occupied_beds,new_manual_occupied_beds,created_at) VALUES(?,?,?,?,?,?,?)")
        .run(crypto.randomUUID(),roomId,room.institution_id,req.user.id,room.manualOccupiedBeds,manualOccupiedBeds,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_ROOM_OCCUPANCY_UPDATED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,room:{id:roomId,manualOccupiedBeds,allocatedBeds:allocated,occupiedBeds:manualOccupiedBeds+allocated,availableBeds:room.capacity-manualOccupiedBeds-allocated}});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-applications/:id/allocation", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const applicationId=String(req.params.id||""),roomId=String(req.body?.roomId||""),requestedBed=String(req.body?.bedLabel||"").trim();
      const application=database.prepare("SELECT id,institution_id,student_user_id,academic_year,status FROM hostel_applications WHERE id=?").get(applicationId);
      if(!application) return res.status(404).json({success:false,message:"Hostel application was not found."});
      const member=getHostelMembership(req,application.institution_id,["reviewer","institution_admin","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active reviewer or institution administrator is required to allot a bed."});
      if(application.status!=="approved") return res.status(409).json({success:false,message:"Approve the hostel application before allotting a room."});
      // A hostel approval is not a substitute for institutional student admission.
      // Require the active student profile that is created by an approved admission
      // or a trusted institution roster import before allocating a physical bed.
      const approvedStudent=database.prepare("SELECT status FROM institution_student_profiles WHERE institution_id=? AND user_id=?").get(application.institution_id,application.student_user_id);
      if(!approvedStudent||approvedStudent.status!=="active") {
        return res.status(409).json({success:false,code:"STUDENT_RECORD_NOT_APPROVED",message:"Bed allotment requires an active student record from an approved admission or authorized institution roster. Complete student admission first."});
      }
      const room=database.prepare("SELECT id,institution_id,building_id,room_number,capacity,manual_occupied_beds AS manualOccupiedBeds,status FROM hostel_rooms WHERE id=? AND institution_id=?").get(roomId,application.institution_id);
      if(!room||room.status!=="active") return res.status(404).json({success:false,message:"Choose an active room in the same institution."});
      const existing=database.prepare("SELECT id FROM hostel_bed_allocations WHERE application_id=? AND status='allocated'").get(applicationId);
      if(existing) return res.status(409).json({success:false,message:"This application already has an active bed allocation. Release it before making another allotment."});
      const occupied=database.prepare("SELECT COUNT(*) AS count FROM hostel_bed_allocations WHERE room_id=? AND academic_year=? AND status='allocated'").get(roomId,application.academic_year).count;
      if(occupied+room.manualOccupiedBeds>=room.capacity) return res.status(409).json({success:false,message:"This room is full for the selected academic year, including warden-entered occupants."});
      let bedLabel=requestedBed;
      if(!bedLabel) {
        const used=new Set(database.prepare("SELECT bed_label FROM hostel_bed_allocations WHERE room_id=? AND academic_year=? AND status='allocated'").all(roomId,application.academic_year).map(row=>row.bed_label));
        for(let index=1;index<=room.manualOccupiedBeds;index++) used.add(String(index));
        for(let index=1;index<=room.capacity;index++){if(!used.has(String(index))){bedLabel=String(index);break;}}
      }
      if(!bedLabel||bedLabel.length>20) return res.status(400).json({success:false,message:"Bed label must be 1–20 characters."});
      if(/^\d+$/.test(bedLabel)&&Number(bedLabel)<=room.manualOccupiedBeds) return res.status(409).json({success:false,message:"That bed is already occupied according to the warden inventory."});
      const now=new Date().toISOString(),id=crypto.randomUUID();
      database.prepare("INSERT INTO hostel_bed_allocations(id,institution_id,application_id,room_id,academic_year,bed_label,status,allocated_by,created_at,updated_at) VALUES(?,?,?,?,?,?,'allocated',?,?,?)")
        .run(id,application.institution_id,applicationId,roomId,application.academic_year,bedLabel,req.user.id,now,now);
      addHostelAudit(applicationId,application.institution_id,req.user.id,"hostel_bed_allocated",null,"allocated");
      if(typeof logEvent==="function") logEvent(req.user.id,"HOSTEL_BED_ALLOCATED",req);
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,allocation:{id,applicationId,roomId,bedLabel,academicYear:application.academic_year,status:"allocated"}});
    } catch(error){if(String(error?.code||"").includes("CONSTRAINT")) return res.status(409).json({success:false,message:"That bed is already allocated. Refresh the room list and choose another bed."});next(error);}
  });

  app.delete("/api/institutions/hostel-allocations/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const allocation=database.prepare("SELECT id,institution_id,application_id,status,checked_in_at,checked_out_at FROM hostel_bed_allocations WHERE id=?").get(String(req.params.id||""));
      if(!allocation) return res.status(404).json({success:false,message:"Bed allocation was not found."});
      const member=getHostelMembership(req,allocation.institution_id,["reviewer","institution_admin","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active reviewer or institution administrator is required."});
      if(allocation.status!=="allocated") return res.status(404).json({success:false,message:"Active bed allocation was not found."});
      if(allocation.checked_in_at&&!allocation.checked_out_at) return res.status(409).json({success:false,message:"Check the student out before releasing this bed."});
      const now=new Date().toISOString();
      database.prepare("UPDATE hostel_bed_allocations SET status='released',updated_at=? WHERE id=?").run(now,allocation.id);
      addHostelAudit(allocation.application_id,allocation.institution_id,req.user.id,"hostel_bed_released","allocated","released");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status:"released"});
    } catch(error){next(error);}
  });

  app.delete("/api/institutions/hostel-applications/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id,status FROM hostel_applications WHERE id=?").get(String(req.params.id||""));
      if(!row||row.student_user_id!==req.user.id) return res.status(404).json({success:false,message:"Hostel application was not found."});
      if(!["submitted","needs_correction"].includes(row.status)) return res.status(409).json({success:false,message:"This hostel application can no longer be withdrawn."});
      const now=new Date().toISOString();
      database.prepare("UPDATE hostel_applications SET status='withdrawn',updated_at=? WHERE id=? AND student_user_id=?").run(now,row.id,req.user.id);
      addHostelAudit(row.id,row.institution_id,req.user.id,"student_withdrew_hostel_application",row.status,"withdrawn");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status:"withdrawn"});
    } catch(error){next(error);}
  });


  // HOSTEL OPERATIONS PHASE 3 — check-in/out, fee ledger and warden reporting.
  try { database.exec("ALTER TABLE hostel_bed_allocations ADD COLUMN checked_in_at TEXT"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  try { database.exec("ALTER TABLE hostel_bed_allocations ADD COLUMN checked_out_at TEXT"); } catch (error) { if (!String(error?.message || "").includes("duplicate column name")) throw error; }
  database.exec(`
    CREATE TABLE IF NOT EXISTS hostel_fee_records (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      allocation_id TEXT NOT NULL REFERENCES hostel_bed_allocations(id),
      academic_year TEXT NOT NULL,
      description TEXT NOT NULL,
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      due_date TEXT,
      status TEXT NOT NULL DEFAULT 'unpaid' CHECK(status IN ('unpaid','partial','paid')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_fee_institution ON hostel_fee_records(institution_id,status,due_date);
    CREATE INDEX IF NOT EXISTS idx_hostel_fee_application ON hostel_fee_records(application_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS hostel_fee_payments (
      id TEXT PRIMARY KEY,
      fee_record_id TEXT NOT NULL REFERENCES hostel_fee_records(id),
      amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
      payment_method TEXT NOT NULL CHECK(payment_method IN ('cash','bank_transfer','upi','other')),
      reference TEXT,
      received_by TEXT NOT NULL REFERENCES users(id),
      received_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_fee_payments_record ON hostel_fee_payments(fee_record_id,received_at);
    CREATE TABLE IF NOT EXISTS hostel_operations_audit (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      details TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_operations_audit ON hostel_operations_audit(institution_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS hostel_visitors(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id),
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      allocation_id TEXT NOT NULL REFERENCES hostel_bed_allocations(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      visitor_name TEXT NOT NULL,relationship TEXT NOT NULL,visitor_phone TEXT,purpose TEXT NOT NULL,vehicle_number TEXT,
      checked_in_at TEXT NOT NULL,checked_out_at TEXT,checked_in_by TEXT NOT NULL REFERENCES users(id),
      checked_out_by TEXT REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_visitors_institution ON hostel_visitors(institution_id,checked_in_at DESC);
    CREATE INDEX IF NOT EXISTS idx_hostel_visitors_allocation ON hostel_visitors(allocation_id,checked_out_at);
    CREATE TABLE IF NOT EXISTS hostel_maintenance_requests(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id),
      application_id TEXT NOT NULL REFERENCES hostel_applications(id),
      allocation_id TEXT NOT NULL REFERENCES hostel_bed_allocations(id),
      room_id TEXT NOT NULL REFERENCES hostel_rooms(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      category TEXT NOT NULL CHECK(category IN ('electrical','plumbing','cleaning','furniture','security','internet','other')),
      description TEXT NOT NULL,priority TEXT NOT NULL DEFAULT 'normal' CHECK(priority IN ('low','normal','high','urgent')),
      status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','acknowledged','in_progress','resolved','rejected')),
      review_note TEXT,reviewed_by TEXT REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL,resolved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_institution ON hostel_maintenance_requests(institution_id,status,priority,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_hostel_maintenance_student ON hostel_maintenance_requests(student_user_id,created_at DESC);
  `);

  function addHostelOperationsAudit(institutionId, applicationId, actorUserId, action, details = null) {
    database.prepare("INSERT INTO hostel_operations_audit(id,institution_id,application_id,actor_user_id,action,details,created_at) VALUES(?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(), institutionId, applicationId, actorUserId, action, details, new Date().toISOString());
  }

  app.get("/api/institutions/hostel-operations", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.query.institutionId||"");
      const member=getHostelMembership(req,institutionId,["reviewer","institution_admin","read_only","warden"]);
      if(!member) return res.status(403).json({success:false,message:"An active institution reviewer, administrator or read-only membership is required."});
      const allocations=database.prepare(`
        SELECT a.id AS allocationId,a.application_id AS applicationId,a.academic_year AS academicYear,
          a.bed_label AS bedLabel,a.status AS allocationStatus,a.checked_in_at AS checkedInAt,
          a.checked_out_at AS checkedOutAt,a.updated_at AS updatedAt,r.room_number AS roomNumber,b.name AS buildingName,
          h.student_user_id AS studentUserId,h.status AS applicationStatus
        FROM hostel_bed_allocations a
        JOIN hostel_applications h ON h.id=a.application_id
        JOIN hostel_rooms r ON r.id=a.room_id
        JOIN hostel_buildings b ON b.id=r.building_id
        WHERE a.institution_id=? ORDER BY a.created_at DESC LIMIT 500
      `).all(institutionId);
      const fees=database.prepare(`
        SELECT f.id,f.application_id AS applicationId,f.allocation_id AS allocationId,
          f.academic_year AS academicYear,f.description,f.amount_paise AS amountPaise,
          f.due_date AS dueDate,f.status,f.created_at AS createdAt,
          COALESCE((SELECT SUM(p.amount_paise) FROM hostel_fee_payments p WHERE p.fee_record_id=f.id),0) AS paidPaise
        FROM hostel_fee_records f WHERE f.institution_id=? ORDER BY f.created_at DESC LIMIT 500
      `).all(institutionId);
      const totals=database.prepare(`
        SELECT COUNT(*) AS totalBeds,
          SUM(CASE WHEN status='allocated' THEN 1 ELSE 0 END) AS allocatedBeds,
          SUM(CASE WHEN checked_in_at IS NOT NULL AND checked_out_at IS NULL THEN 1 ELSE 0 END) AS currentlyCheckedIn
        FROM hostel_bed_allocations WHERE institution_id=?
      `).get(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,allocations,fees,summary:{totalBeds:totals.totalBeds||0,allocatedBeds:totals.allocatedBeds||0,currentlyCheckedIn:totals.currentlyCheckedIn||0}});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-allocations/:id/check-in", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,application_id,status,checked_in_at,checked_out_at FROM hostel_bed_allocations WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Bed allocation was not found."});
      if(!getHostelMembership(req,row.institution_id,["reviewer","institution_admin","warden"])) return res.status(403).json({success:false,message:"An active reviewer or institution administrator is required."});
      if(row.status!=="allocated") return res.status(404).json({success:false,message:"Active bed allocation was not found."});
      if(row.checked_in_at&&!row.checked_out_at) return res.status(409).json({success:false,message:"Student is already checked in."});
      const now=new Date().toISOString();
      database.prepare("UPDATE hostel_bed_allocations SET checked_in_at=?,checked_out_at=NULL,updated_at=? WHERE id=?").run(now,now,row.id);
      addHostelOperationsAudit(row.institution_id,row.application_id,req.user.id,"student_checked_in");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,checkedInAt:now});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-allocations/:id/check-out", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,application_id,status,checked_in_at,checked_out_at FROM hostel_bed_allocations WHERE id=?").get(String(req.params.id||""));
      if(!row||row.status!=="allocated") return res.status(404).json({success:false,message:"Active bed allocation was not found."});
      if(!getHostelMembership(req,row.institution_id,["reviewer","institution_admin","warden"])) return res.status(403).json({success:false,message:"An active reviewer or institution administrator is required."});
      if(!row.checked_in_at||row.checked_out_at) return res.status(409).json({success:false,message:"Student must be checked in before check-out."});
      const now=new Date().toISOString();
      database.prepare("UPDATE hostel_bed_allocations SET checked_out_at=?,updated_at=? WHERE id=?").run(now,now,row.id);
      addHostelOperationsAudit(row.institution_id,row.application_id,req.user.id,"student_checked_out");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,checkedOutAt:now});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-applications/:id/fees", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const applicationId=String(req.params.id||""),description=String(req.body?.description||"Hostel fee").trim();
      const amount=Number(req.body?.amount),dueDate=String(req.body?.dueDate||"").trim();
      const application=database.prepare("SELECT id,institution_id,academic_year,status FROM hostel_applications WHERE id=?").get(applicationId);
      if(!application) return res.status(404).json({success:false,message:"Hostel application was not found."});
      if(!getHostelMembership(req,application.institution_id,["institution_admin","warden"])) return res.status(403).json({success:false,message:"An active institution administrator is required to create hostel fees."});
      const allocation=database.prepare("SELECT id FROM hostel_bed_allocations WHERE application_id=? AND status='allocated'").get(applicationId);
      if(!allocation) return res.status(409).json({success:false,message:"A bed must be allocated before hostel fees are added."});
      if(description.length<2||description.length>100||!Number.isFinite(amount)||amount<=0||amount>1000000||!/^\d+(\.\d{1,2})?$/.test(String(req.body?.amount??""))||(dueDate&&!/^20\d{2}-\d{2}-\d{2}$/.test(dueDate))) return res.status(400).json({success:false,message:"Enter a valid fee description, amount and due date."});
      const amountPaise=Math.round(amount*100),id=crypto.randomUUID(),now=new Date().toISOString();
      database.prepare("INSERT INTO hostel_fee_records(id,institution_id,application_id,allocation_id,academic_year,description,amount_paise,due_date,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,'unpaid',?,?,?)")
        .run(id,application.institution_id,applicationId,allocation.id,application.academic_year,description,amountPaise,dueDate||null,req.user.id,now,now);
      addHostelOperationsAudit(application.institution_id,applicationId,req.user.id,"hostel_fee_created",String(amountPaise));
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,fee:{id,applicationId,description,amountPaise,dueDate:dueDate||null,status:"unpaid"}});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-fees/:id/payments", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const fee=database.prepare("SELECT id,institution_id,application_id,amount_paise FROM hostel_fee_records WHERE id=?").get(String(req.params.id||""));
      if(!fee) return res.status(404).json({success:false,message:"Hostel fee record was not found."});
      if(!getHostelMembership(req,fee.institution_id,["reviewer","institution_admin","warden"])) return res.status(403).json({success:false,message:"An active reviewer or institution administrator is required to record a received payment."});
      const amount=Number(req.body?.amount),method=String(req.body?.paymentMethod||""),reference=String(req.body?.reference||"").trim();
      if(!Number.isFinite(amount)||amount<=0||amount>1000000||!/^\d+(\.\d{1,2})?$/.test(String(req.body?.amount??""))||!["cash","bank_transfer","upi","other"].includes(method)||reference.length>100) return res.status(400).json({success:false,message:"Enter a valid amount, payment method and optional reference."});
      const amountPaise=Math.round(amount*100);
      const paid=database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS total FROM hostel_fee_payments WHERE fee_record_id=?").get(fee.id).total;
      if(paid+amountPaise>fee.amount_paise) return res.status(409).json({success:false,message:"Payment exceeds the outstanding fee balance."});
      const now=new Date().toISOString(),id=crypto.randomUUID();
      database.prepare("INSERT INTO hostel_fee_payments(id,fee_record_id,amount_paise,payment_method,reference,received_by,received_at) VALUES(?,?,?,?,?,?,?)")
        .run(id,fee.id,amountPaise,method,reference||null,req.user.id,now);
      const nextPaid=paid+amountPaise,status=nextPaid===fee.amount_paise?"paid":"partial";
      database.prepare("UPDATE hostel_fee_records SET status=?,updated_at=? WHERE id=?").run(status,now,fee.id);
      addHostelOperationsAudit(fee.institution_id,fee.application_id,req.user.id,"hostel_fee_payment_recorded",String(amountPaise));
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,payment:{id,feeRecordId:fee.id,amountPaise,paymentMethod:method,reference:reference||null,receivedAt:now},status,paidPaise:nextPaid});
    } catch(error){next(error);}
  });

  app.get("/api/institutions/my-hostel-fees", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const fees=database.prepare(`
        SELECT f.id,f.institution_id AS institutionId,f.description,f.amount_paise AS amountPaise,f.due_date AS dueDate,f.status,
          f.academic_year AS academicYear,i.name AS institutionName,
          COALESCE((SELECT SUM(p.amount_paise) FROM hostel_fee_payments p WHERE p.fee_record_id=f.id),0) AS paidPaise
        FROM hostel_fee_records f
        JOIN hostel_applications h ON h.id=f.application_id
        JOIN institutions i ON i.id=f.institution_id
        WHERE h.student_user_id=? ORDER BY f.created_at DESC LIMIT 100
      `).all(req.user.id).filter(row=>hasInstitutionFeature(row.institutionId,"hostel"));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,fees});
    } catch(error){next(error);}
  });

  // INSTITUTION SCHOLARSHIPS — institution-managed programs and student applications.
  database.exec(`
    CREATE TABLE IF NOT EXISTS scholarship_programs (
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      eligibility TEXT NOT NULL,
      award_amount_paise INTEGER NOT NULL CHECK(award_amount_paise > 0),
      deadline TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
      created_by TEXT NOT NULL REFERENCES users(id),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_programs_institution ON scholarship_programs(institution_id,status,deadline);
    CREATE TABLE IF NOT EXISTS scholarship_applications (
      id TEXT PRIMARY KEY,
      program_id TEXT NOT NULL REFERENCES scholarship_programs(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      student_user_id TEXT NOT NULL REFERENCES users(id),
      academic_year TEXT NOT NULL,
      encrypted_details TEXT NOT NULL,
      document_ids_json TEXT NOT NULL DEFAULT '[]',
      status TEXT NOT NULL DEFAULT 'submitted' CHECK(status IN ('submitted','needs_correction','approved','rejected','withdrawn')),
      encrypted_review_note TEXT,
      reviewed_by TEXT,
      consented_at TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(program_id,student_user_id,academic_year)
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_applications_institution ON scholarship_applications(institution_id,status,created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_scholarship_applications_student ON scholarship_applications(student_user_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS scholarship_audit (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL REFERENCES scholarship_applications(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_audit_application ON scholarship_audit(application_id,created_at DESC);
    CREATE TABLE IF NOT EXISTS scholarship_document_access_audit (
      id TEXT PRIMARY KEY,
      application_id TEXT NOT NULL REFERENCES scholarship_applications(id),
      institution_id TEXT NOT NULL REFERENCES institutions(id),
      document_id TEXT NOT NULL,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      outcome TEXT NOT NULL CHECK(outcome IN ('success','denied','not_found','error')),
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_scholarship_document_audit_application ON scholarship_document_access_audit(application_id,created_at DESC);
  `);

  function addScholarshipAudit(applicationId,institutionId,actorUserId,action,fromStatus=null,toStatus=null) {
    database.prepare("INSERT INTO scholarship_audit(id,application_id,institution_id,actor_user_id,action,from_status,to_status,created_at) VALUES(?,?,?,?,?,?,?,?)")
      .run(crypto.randomUUID(),applicationId,institutionId,actorUserId,action,fromStatus,toStatus,new Date().toISOString());
  }

  app.get("/api/institutions/scholarship-workspace", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.query.institutionId||"");
      if(!hasInstitutionFeature(institutionId,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const membership=getInstitutionMembership(req.user.id,institutionId);
      if(!membership||membership.status!=="active"||!["student","reviewer","institution_admin","read_only"].includes(membership.role))
        return res.status(403).json({success:false,message:"An active institution membership is required for scholarship access."});
      const programs=database.prepare(`
        SELECT id,institution_id AS institutionId,title,description,eligibility,
          award_amount_paise AS awardAmountPaise,deadline,status,created_at AS createdAt
        FROM scholarship_programs WHERE institution_id=? ORDER BY deadline ASC,created_at DESC LIMIT 200
      `).all(institutionId);
      const isStudent=membership.role==="student";
      const rows=database.prepare(`
        SELECT a.id,a.program_id AS programId,a.institution_id AS institutionId,
          a.student_user_id AS studentUserId,a.academic_year AS academicYear,
          a.encrypted_details AS encryptedDetails,a.document_ids_json AS documentIdsJson,
          a.status,a.encrypted_review_note AS encryptedReviewNote,a.consented_at AS consentedAt,
          a.created_at AS createdAt,a.updated_at AS updatedAt,p.title AS programTitle,
          p.award_amount_paise AS awardAmountPaise,p.deadline,
          COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.scholarship_application_id=a.id AND w.status IN ('requested','approved')),0) AS feeWaiverCommittedPaise,
          COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.scholarship_application_id=a.id AND w.status='approved'),0) AS feeWaiverApprovedPaise,
          COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.scholarship_application_id=a.id AND w.status='requested'),0) AS feeWaiverPendingPaise
        FROM scholarship_applications a JOIN scholarship_programs p ON p.id=a.program_id
        WHERE a.institution_id=? ${isStudent ? "AND a.student_user_id=?" : ""}
        ORDER BY a.created_at DESC LIMIT 300
      `).all(...(isStudent?[institutionId,req.user.id]:[institutionId]));
      const applications=rows.map(row=>{
        let details={},reviewNote="";
        try{details=jsonDecrypt(JSON.parse(row.encryptedDetails),key)||{};}catch{}
        try{reviewNote=row.encryptedReviewNote?String(jsonDecrypt(JSON.parse(row.encryptedReviewNote),key)?.note||""):"";}catch{}
        let documentIds=[];try{documentIds=JSON.parse(row.documentIdsJson)||[];}catch{}
        const documents=documentIds.length?database.prepare("SELECT id,original_name AS name,mime_type AS mimeType,size_bytes AS sizeBytes,document_category AS category FROM secure_documents WHERE user_id=? AND deleted_at IS NULL AND id IN ("+documentIds.map(()=>"?").join(",")+")").all(row.studentUserId,...documentIds):[];
        return {...row,encryptedDetails:undefined,encryptedReviewNote:undefined,documentIdsJson:undefined,
          studentNote:String(details.studentNote||""),documentIds,documents,reviewNote};
      });
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,membershipRole:membership.role,programs,applications});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/scholarship-programs", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.body?.institutionId||""),title=String(req.body?.title||"").trim(),
        description=String(req.body?.description||"").trim(),eligibility=String(req.body?.eligibility||"").trim(),
        deadline=String(req.body?.deadline||"").trim(),amount=Number(req.body?.awardAmount);
      if(!hasInstitutionFeature(institutionId,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||member.role!=="institution_admin")
        return res.status(403).json({success:false,message:"An active institution administrator is required to publish scholarship programs."});
      const today=new Date().toISOString().slice(0,10);
      if(title.length<3||title.length>100||description.length<20||description.length>2000||
        eligibility.length<10||eligibility.length>1000||!Number.isFinite(amount)||amount<=0||amount>10000000||
        !/^\d+(\.\d{1,2})?$/.test(String(req.body?.awardAmount??""))||
        !/^20\d{2}-\d{2}-\d{2}$/.test(deadline)||deadline<today)
        return res.status(400).json({success:false,message:"Enter a valid title, description, eligibility, award amount and future application deadline."});
      const id=crypto.randomUUID(),now=new Date().toISOString(),awardAmountPaise=Math.round(amount*100);
      database.prepare("INSERT INTO scholarship_programs(id,institution_id,title,description,eligibility,award_amount_paise,deadline,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'active',?,?,?)")
        .run(id,institutionId,title,description,eligibility,awardAmountPaise,deadline,req.user.id,now,now);
      if(typeof logEvent==="function") logEvent(req.user.id,"SCHOLARSHIP_PROGRAM_CREATED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,program:{id,institutionId,title,description,eligibility,awardAmountPaise,deadline,status:"active",createdAt:now}});
    } catch(error){next(error);}
  });

  app.delete("/api/institutions/scholarship-programs/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const program=database.prepare("SELECT id,institution_id FROM scholarship_programs WHERE id=?").get(String(req.params.id||""));
      if(!program) return res.status(404).json({success:false,message:"Scholarship program was not found."});
      if(!hasInstitutionFeature(program.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,program.institution_id);
      if(!member||member.status!=="active"||member.role!=="institution_admin") return res.status(403).json({success:false,message:"An active institution administrator is required to delete scholarship programs."});
      const applicationCount=database.prepare("SELECT COUNT(*) AS count FROM scholarship_applications WHERE program_id=?").get(program.id).count;
      if(applicationCount>0) return res.status(409).json({success:false,code:"SCHOLARSHIP_HAS_APPLICATIONS",applicationCount,message:"This program has applications. Close it instead; application and review history is protected from deletion."});
      database.prepare("DELETE FROM scholarship_programs WHERE id=? AND institution_id=?").run(program.id,program.institution_id);
      if(typeof logEvent==="function") logEvent(req.user.id,"SCHOLARSHIP_PROGRAM_DELETED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,deleted:true});
    } catch(error){next(error);}
  });

  app.patch("/api/institutions/scholarship-programs/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const program=database.prepare("SELECT id,institution_id,status FROM scholarship_programs WHERE id=?").get(String(req.params.id||""));
      if(!program) return res.status(404).json({success:false,message:"Scholarship program was not found."});
      if(!hasInstitutionFeature(program.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,program.institution_id);
      if(!member||member.status!=="active"||member.role!=="institution_admin")
        return res.status(403).json({success:false,message:"An active institution administrator is required to update scholarship programs."});
      const status=String(req.body?.status||"");
      if(!["active","closed"].includes(status)) return res.status(400).json({success:false,message:"Choose active or closed status."});
      database.prepare("UPDATE scholarship_programs SET status=?,updated_at=? WHERE id=?").run(status,new Date().toISOString(),program.id);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/scholarship-programs/:id/applications", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const program=database.prepare("SELECT id,institution_id,title,deadline,status FROM scholarship_programs WHERE id=?").get(String(req.params.id||""));
      if(!program) return res.status(404).json({success:false,message:"Scholarship program was not found."});
      if(!hasInstitutionFeature(program.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,program.institution_id);
      if(!member||member.status!=="active"||member.role!=="student")
        return res.status(403).json({success:false,message:"An active student membership is required to apply."});
      if(program.status!=="active"||program.deadline<new Date().toISOString().slice(0,10))
        return res.status(409).json({success:false,message:"This scholarship program is closed or its deadline has passed."});
      const academicYear=String(req.body?.academicYear||""),studentNote=String(req.body?.studentNote||"").trim();
      const documentIds=Array.isArray(req.body?.documentIds)?[...new Set(req.body.documentIds.map(value=>String(value)))]:[];
      if(req.body?.consent!==true||!/^20\d{2}-20\d{2}$/.test(academicYear)||studentNote.length>1000||documentIds.length>10||documentIds.some(id=>!id||id.length>128))
        return res.status(400).json({success:false,message:"Confirm consent, enter a valid academic year and keep the note and document selection within the allowed limits."});
      if(documentIds.length){
        const marks=documentIds.map(()=>"?").join(",");
        const owned=database.prepare("SELECT id FROM secure_documents WHERE user_id=? AND deleted_at IS NULL AND id IN ("+marks+")").all(req.user.id,...documentIds);
        if(owned.length!==documentIds.length) return res.status(400).json({success:false,message:"Choose only active documents from your own SecureID Vault."});
      }
      const now=new Date().toISOString(),encryptedDetails=JSON.stringify(jsonEncrypt({studentNote},key)),documentIdsJson=JSON.stringify(documentIds);
      const existing=database.prepare("SELECT id,status FROM scholarship_applications WHERE program_id=? AND student_user_id=? AND academic_year=?").get(program.id,req.user.id,academicYear);
      if(existing){
        if(!["needs_correction","withdrawn"].includes(existing.status))
          return res.status(409).json({success:false,message:"You have already applied to this scholarship for that academic year."});
        database.prepare("UPDATE scholarship_applications SET encrypted_details=?,document_ids_json=?,status='submitted',encrypted_review_note=NULL,reviewed_by=NULL,consented_at=?,updated_at=? WHERE id=?")
          .run(encryptedDetails,documentIdsJson,now,now,existing.id);
        addScholarshipAudit(existing.id,program.institution_id,req.user.id,"student_resubmitted",existing.status,"submitted");
        res.setHeader("Cache-Control","private, no-store");
        return res.status(200).json({success:true,application:{id:existing.id,programId:program.id,programTitle:program.title,academicYear,status:"submitted",consentedAt:now,documentCount:documentIds.length}});
      }
      const id=crypto.randomUUID();
      database.prepare("INSERT INTO scholarship_applications(id,program_id,institution_id,student_user_id,academic_year,encrypted_details,document_ids_json,status,consented_at,created_at,updated_at) VALUES(?,?,?,?,?,?,?,'submitted',?,?,?)")
        .run(id,program.id,program.institution_id,req.user.id,academicYear,encryptedDetails,documentIdsJson,now,now,now);
      addScholarshipAudit(id,program.institution_id,req.user.id,"student_submitted",null,"submitted");
      if(typeof logEvent==="function") logEvent(req.user.id,"SCHOLARSHIP_APPLICATION_SUBMITTED",req);
      res.setHeader("Cache-Control","private, no-store");
      res.status(201).json({success:true,application:{id,programId:program.id,programTitle:program.title,academicYear,status:"submitted",consentedAt:now,documentCount:documentIds.length}});
    } catch(error){
      const databaseCode=String(error?.code||""),databaseMessage=String(error?.message||"");
      if(databaseCode.includes("CONSTRAINT")||/constraint failed|unique constraint/i.test(databaseMessage))
        return res.status(409).json({success:false,message:"You have already applied to this scholarship for that academic year."});
      next(error);
    }
  });

  app.patch("/api/institutions/scholarship-applications/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id,status FROM scholarship_applications WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Scholarship application was not found."});
      if(!hasInstitutionFeature(row.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,row.institution_id);
      if(!member||member.status!=="active"||!["reviewer","institution_admin"].includes(member.role))
        return res.status(403).json({success:false,message:"An active institution reviewer or administrator is required to review applications."});
      const status=String(req.body?.status||""),note=String(req.body?.reviewNote||"").trim();
      if(!["needs_correction","approved","rejected"].includes(status)||note.length>500)
        return res.status(400).json({success:false,message:"Choose a valid review outcome and keep the note within 500 characters."});
      if(["approved","rejected","withdrawn"].includes(row.status))
        return res.status(409).json({success:false,message:"This scholarship application is already closed."});
      const encryptedNote=note?JSON.stringify(jsonEncrypt({note},key)):null,now=new Date().toISOString();
      database.prepare("UPDATE scholarship_applications SET status=?,encrypted_review_note=?,reviewed_by=?,updated_at=? WHERE id=?")
        .run(status,encryptedNote,req.user.id,now,row.id);
      addScholarshipAudit(row.id,row.institution_id,req.user.id,"review_status_changed",row.status,status);
      if(typeof logEvent==="function") logEvent(req.user.id,"SCHOLARSHIP_APPLICATION_REVIEWED",req);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,application:{id:row.id,status,reviewNote:note,updatedAt:now}});
    } catch(error){next(error);}
  });

  app.post("/api/institutions/scholarship-applications/:id/fee-waivers", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const applicationId=String(req.params.id||""),invoiceId=String(req.body?.invoiceId||"");
      const amountPaise=Number(req.body?.amountPaise),idempotencyKey=String(req.get("Idempotency-Key")||req.body?.idempotencyKey||"").trim().slice(0,100);
      const application=database.prepare(`SELECT a.id,a.institution_id AS institutionId,a.student_user_id AS studentUserId,a.status,
        p.title AS programTitle,p.award_amount_paise AS awardAmountPaise
        FROM scholarship_applications a JOIN scholarship_programs p ON p.id=a.program_id WHERE a.id=?`).get(applicationId);
      if(!application)return res.status(404).json({success:false,message:"Scholarship application was not found."});
      if(!hasInstitutionFeature(application.institutionId,"scholarship")||!hasInstitutionFeature(application.institutionId,"finance"))
        return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Both scholarship and finance features must be enabled for fee-waiver allocation."});
      const member=getInstitutionMembership(req.user.id,application.institutionId);
      if(!member||member.status!=="active"||member.role!=="institution_admin")
        return res.status(403).json({success:false,message:"An active institution administrator is required to allocate an approved scholarship."});
      if(application.status!=="approved")return res.status(409).json({success:false,message:"Only an approved scholarship application can be allocated to fee invoices."});
      if(!invoiceId||!Number.isSafeInteger(amountPaise)||amountPaise<1||idempotencyKey.length<12)
        return res.status(400).json({success:false,message:"Choose a student invoice, enter a valid amount in paise and provide an idempotency key."});
      const result=(()=>{
        database.exec("BEGIN IMMEDIATE");
        try{
          const duplicate=database.prepare("SELECT id,status,amount_paise AS amountPaise FROM institution_fee_waivers WHERE institution_id=? AND idempotency_key=?").get(application.institutionId,idempotencyKey);
          if(duplicate){database.exec("COMMIT");return {duplicate:true,waiver:duplicate};}
          const invoice=database.prepare("SELECT id,amount_paise AS amountPaise,status FROM institution_fee_invoices WHERE id=? AND institution_id=? AND student_user_id=?").get(invoiceId,application.institutionId,application.studentUserId);
          if(!invoice||invoice.status==="cancelled")throw Object.assign(new Error("Choose a valid, active invoice belonging to this scholarship applicant."),{status:404});
          const committed=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE scholarship_application_id=? AND status IN ('requested','approved')").get(applicationId).n);
          const remainingAward=Math.max(0,Number(application.awardAmountPaise)-committed);
          if(amountPaise>remainingAward)throw Object.assign(new Error("This amount exceeds the remaining unallocated scholarship award."),{status:409});
          const grossPaid=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_payments WHERE invoice_id=? AND institution_id=?").get(invoiceId,application.institutionId).n);
          const refunded=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_refund_requests WHERE invoice_id=? AND institution_id=? AND status='recorded'").get(invoiceId,application.institutionId).n);
          const paid=Math.max(0,grossPaid-refunded);
          const approved=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE invoice_id=? AND institution_id=? AND status='approved'").get(invoiceId,application.institutionId).n);
          const pending=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE invoice_id=? AND institution_id=? AND status='requested'").get(invoiceId,application.institutionId).n);
          const available=Math.max(0,Number(invoice.amountPaise)-paid-approved-pending);
          if(amountPaise>available)throw Object.assign(new Error("The selected invoice does not have enough unallocated balance after payments and other waiver requests."),{status:409});
          const timestamp=new Date().toISOString(),waiverId=crypto.randomUUID();
          const reason=`Approved scholarship: ${application.programTitle}. Application ${applicationId}.`;
          database.prepare(`INSERT INTO institution_fee_waivers
            (id,institution_id,invoice_id,student_user_id,amount_paise,category,reason,status,idempotency_key,requested_by,scholarship_application_id,requested_at,updated_at)
            VALUES(?,?,?,?,?,'merit',?,'requested',?,?,?,?,?)`)
            .run(waiverId,application.institutionId,invoiceId,application.studentUserId,amountPaise,reason,idempotencyKey,req.user.id,applicationId,timestamp,timestamp);
          database.prepare(`INSERT INTO institution_fee_waiver_audit
            (id,institution_id,waiver_id,actor_user_id,action,from_status,to_status,details_json,created_at)
            VALUES(?,?,?,?,'scholarship_award_requested',NULL,'requested',?,?)`)
            .run(crypto.randomUUID(),application.institutionId,waiverId,req.user.id,JSON.stringify({applicationId,amountPaise,invoiceId}),timestamp);
          addScholarshipAudit(applicationId,application.institutionId,req.user.id,"fee_waiver_requested","approved","approved");
          database.exec("COMMIT");
          return {duplicate:false,waiver:{id:waiverId,status:"requested",amountPaise,invoiceId,scholarshipApplicationId:applicationId},remainingAwardPaise:remainingAward-amountPaise};
        }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      })();
      res.setHeader("Cache-Control","private, no-store");res.status(result.duplicate?200:201).json({success:true,...result});
    }catch(error){if(error.status)return res.status(error.status).json({success:false,message:error.message});next(error);}
  });

  app.delete("/api/institutions/scholarship-applications/:id", enforceSameOrigin, requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id,status FROM scholarship_applications WHERE id=?").get(String(req.params.id||""));
      if(!row||row.student_user_id!==req.user.id) return res.status(404).json({success:false,message:"Scholarship application was not found."});
      if(!["submitted","needs_correction"].includes(row.status)) return res.status(409).json({success:false,message:"This scholarship application can no longer be withdrawn."});
      const now=new Date().toISOString();
      database.prepare("UPDATE scholarship_applications SET status='withdrawn',updated_at=? WHERE id=?").run(now,row.id);
      addScholarshipAudit(row.id,row.institution_id,req.user.id,"student_withdrew",row.status,"withdrawn");
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status:"withdrawn"});
    } catch(error){next(error);}
  });

  // CONSENTED SCHOLARSHIP DOCUMENT PREVIEW — view-only, scoped to the submitted application.
  const scholarshipPreviewIpLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many document preview requests. Try again later." }
  });
  app.get("/api/institutions/scholarship-applications/:id/documents/:documentId/preview", scholarshipPreviewIpLimiter, requireAuth, requireMfaProduction, async (req,res,next) => {
    res.setHeader("Cache-Control","private, no-store, max-age=0");
    const applicationId=String(req.params.id||""),documentId=String(req.params.documentId||"");
    let auditContext=null;
    try {
      const application=database.prepare("SELECT id,institution_id,student_user_id,status,document_ids_json,consented_at FROM scholarship_applications WHERE id=?").get(applicationId);
      if(!application) return res.status(404).json({success:false,message:"Scholarship application was not found."});
      if(!hasInstitutionFeature(application.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      auditContext={applicationId,institutionId:application.institution_id,documentId,actorUserId:req.user.id};
      const member=getInstitutionMembership(req.user.id,application.institution_id);
      if(!member||member.status!=="active"||!["reviewer","institution_admin"].includes(member.role)) {
        database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','denied',?)")
          .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
        return res.status(403).json({success:false,message:"An active institution reviewer or administrator is required to preview scholarship documents."});
      }
      let selectedIds=[];try{selectedIds=JSON.parse(application.document_ids_json)||[];}catch{}
      if(!application.consented_at||!["submitted","needs_correction"].includes(application.status)||!selectedIds.includes(documentId)) {
        database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','denied',?)")
          .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
        return res.status(403).json({success:false,message:"This document is not currently shared for scholarship review."});
      }
      // Bound repeated encrypted-file reads per IP and account before touching storage.
      enforceShareRateLimit(database,req,req.user.id);
      const document=database.prepare("SELECT id,user_id,original_name,mime_type,size_bytes,encrypted_path FROM secure_documents WHERE id=? AND user_id=? AND deleted_at IS NULL")
        .get(documentId,application.student_user_id);
      if(!document) {
        database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','not_found',?)")
          .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
        return res.status(404).json({success:false,message:"The student's selected Vault document is no longer available."});
      }
      assertWalletUnlocked(application.student_user_id);
      const payload=JSON.parse(await readEncryptedDocument(document.encrypted_path));
      const buffer=decryptBuffer(payload,key);
      if(buffer.length!==Number(document.size_bytes)||!ALLOWED_MIME.has(document.mime_type)) {
        database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','error',?)")
          .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
        return res.status(422).json({success:false,message:"The stored document failed its integrity check."});
      }
      const actual=await fileTypeFromBuffer(buffer);
      if(!actual||actual.mime!==document.mime_type) {
        database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','error',?)")
          .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
        return res.status(422).json({success:false,message:"The document content does not match its stored file type."});
      }
      database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','success',?)")
        .run(crypto.randomUUID(),application.id,application.institution_id,documentId,req.user.id,new Date().toISOString());
      res.setHeader("X-Content-Type-Options","nosniff");
      res.setHeader("Content-Security-Policy","sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:");
      res.setHeader("Content-Disposition","inline; filename=\""+safeFilename(document.original_name)+"\"");
      res.type(document.mime_type);
      return res.status(200).send(buffer);
    } catch(error) {
      if(auditContext) {
        try { database.prepare("INSERT INTO scholarship_document_access_audit(id,application_id,institution_id,document_id,actor_user_id,action,outcome,created_at) VALUES(?,?,?,?,?,'preview','error',?)")
          .run(crypto.randomUUID(),auditContext.applicationId,auditContext.institutionId,auditContext.documentId,auditContext.actorUserId,new Date().toISOString()); } catch {}
      }
      next(error);
    }
  });

  app.get("/api/institutions/scholarship-applications/:id/audit", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const row=database.prepare("SELECT id,institution_id,student_user_id FROM scholarship_applications WHERE id=?").get(String(req.params.id||""));
      if(!row) return res.status(404).json({success:false,message:"Scholarship application was not found."});
      if(!hasInstitutionFeature(row.institution_id,"scholarship")) return res.status(403).json({success:false,code:"FEATURE_NOT_ENTITLED",message:"Scholarship management is not enabled for this institution's subscription."});
      const member=getInstitutionMembership(req.user.id,row.institution_id),isStudent=row.student_user_id===req.user.id;
      if(!isStudent&&(!member||member.status!=="active"||!["reviewer","institution_admin","read_only"].includes(member.role)))
        return res.status(403).json({success:false,message:"You do not have access to this scholarship history."});
      const audit=database.prepare("SELECT action,from_status AS fromStatus,to_status AS toStatus,created_at AS createdAt FROM scholarship_audit WHERE application_id=? ORDER BY created_at ASC LIMIT 100").all(row.id);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,audit});
    } catch(error){next(error);}
  });

  // HOSTEL VISITORS — checked-in residents only; visitor identity is limited to operational fields.
  app.get("/api/institutions/hostel-visitors", requireAuth, requireMfaProduction, (req,res,next) => {
    try {
      const institutionId=String(req.query.institutionId||"");
      const member=getHostelMembership(req,institutionId,["institution_admin","warden"]);
      if(!member)return res.status(403).json({success:false,message:"An active hostel administrator or warden is required."});
      const visitors=database.prepare(`SELECT v.id,v.application_id AS applicationId,v.allocation_id AS allocationId,
        v.student_user_id AS studentUserId,u.email AS studentEmail,v.visitor_name AS visitorName,
        v.relationship,v.visitor_phone AS visitorPhone,v.purpose,v.vehicle_number AS vehicleNumber,
        v.checked_in_at AS checkedInAt,v.checked_out_at AS checkedOutAt,v.created_at AS createdAt,
        v.checked_in_by AS checkedInBy,v.checked_out_by AS checkedOutBy,
        r.room_number AS roomNumber,b.name AS buildingName
        FROM hostel_visitors v JOIN users u ON u.id=v.student_user_id
        JOIN hostel_bed_allocations a ON a.id=v.allocation_id
        JOIN hostel_rooms r ON r.id=a.room_id JOIN hostel_buildings b ON b.id=r.building_id
        WHERE v.institution_id=? ORDER BY v.checked_in_at DESC LIMIT 300`).all(institutionId);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,visitors,canManage:["institution_admin","warden"].includes(member.role)});
    }catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-visitors",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=String(req.body?.institutionId||""),allocationId=String(req.body?.allocationId||"");
      const member=getHostelMembership(req,institutionId,["institution_admin","warden"]);
      if(!member)return res.status(403).json({success:false,message:"An active hostel administrator or warden is required to log visitors."});
      const visitorName=String(req.body?.visitorName||"").trim(),relationship=String(req.body?.relationship||"").trim(),
        purpose=String(req.body?.purpose||"").trim(),visitorPhone=String(req.body?.visitorPhone||"").trim(),
        vehicleNumber=String(req.body?.vehicleNumber||"").trim();
      if(visitorName.length<2||visitorName.length>100||relationship.length<2||relationship.length>60||
        purpose.length<5||purpose.length>300||visitorPhone.length>20||vehicleNumber.length>24)
        return res.status(400).json({success:false,message:"Enter a visitor name, relationship, purpose and valid optional contact/vehicle details."});
      if(visitorPhone&&!/^[+0-9 ()-]{7,20}$/.test(visitorPhone))return res.status(400).json({success:false,message:"Enter a valid visitor phone number."});
      database.exec("BEGIN IMMEDIATE");
      let allocation;
      const timestamp=new Date().toISOString(),id=crypto.randomUUID();
      try{
        allocation=database.prepare(`SELECT a.id,a.institution_id AS institutionId,a.application_id AS applicationId,
          h.student_user_id AS studentUserId FROM hostel_bed_allocations a JOIN hostel_applications h ON h.id=a.application_id
          WHERE a.id=? AND a.institution_id=? AND a.status='allocated' AND a.checked_in_at IS NOT NULL AND a.checked_out_at IS NULL`).get(allocationId,institutionId);
        if(!allocation){database.exec("ROLLBACK");return res.status(409).json({success:false,message:"Choose a currently checked-in hostel resident."});}
        database.prepare(`INSERT INTO hostel_visitors(id,institution_id,application_id,allocation_id,student_user_id,visitor_name,relationship,visitor_phone,purpose,vehicle_number,checked_in_at,checked_in_by,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(id,institutionId,allocation.applicationId,allocationId,allocation.studentUserId,visitorName,relationship,visitorPhone||null,purpose,vehicleNumber||null,timestamp,req.user.id,timestamp,timestamp);
        addHostelOperationsAudit(institutionId,allocation.applicationId,req.user.id,"visitor_checked_in",JSON.stringify({visitorId:id,visitorName,relationship}));
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,visitor:{id,allocationId,visitorName,relationship,purpose,checkedInAt:timestamp}});
    }catch(error){next(error);}
  });

  app.patch("/api/institutions/hostel-visitors/:id/check-out",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const visitor=database.prepare("SELECT id,institution_id AS institutionId,application_id AS applicationId,checked_out_at AS checkedOutAt FROM hostel_visitors WHERE id=?").get(String(req.params.id||""));
      if(!visitor)return res.status(404).json({success:false,message:"Visitor entry was not found."});
      if(!getHostelMembership(req,visitor.institutionId,["institution_admin","warden"]))return res.status(403).json({success:false,message:"An active hostel administrator or warden is required."});
      if(visitor.checkedOutAt)return res.status(409).json({success:false,message:"This visitor has already checked out."});
      const timestamp=new Date().toISOString();
      database.exec("BEGIN IMMEDIATE");
      try{
        const updated=database.prepare("UPDATE hostel_visitors SET checked_out_at=?,checked_out_by=?,updated_at=? WHERE id=? AND checked_out_at IS NULL").run(timestamp,req.user.id,timestamp,visitor.id);
        if(updated.changes!==1){database.exec("ROLLBACK");return res.status(409).json({success:false,message:"This visitor has already checked out."});}
        addHostelOperationsAudit(visitor.institutionId,visitor.applicationId,req.user.id,"visitor_checked_out",JSON.stringify({visitorId:visitor.id}));
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,checkedOutAt:timestamp});
    }catch(error){next(error);}
  });

  // HOSTEL MAINTENANCE — residents can create/view their own tickets; wardens manage the queue.
  app.get("/api/institutions/hostel-maintenance",requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=String(req.query.institutionId||"");
      const member=getHostelMembership(req,institutionId,["student","reviewer","institution_admin","warden","read_only"]);
      if(!member)return res.status(403).json({success:false,message:"An active hostel membership is required."});
      const isStudent=member.role==="student";
      const requests=database.prepare(`SELECT m.id,m.institution_id AS institutionId,m.application_id AS applicationId,
        m.allocation_id AS allocationId,m.student_user_id AS studentUserId,u.email AS studentEmail,
        m.room_id AS roomId,r.room_number AS roomNumber,b.name AS buildingName,m.category,m.description,m.priority,m.status,
        m.review_note AS reviewNote,m.reviewed_by AS reviewedBy,m.created_at AS createdAt,m.updated_at AS updatedAt,m.resolved_at AS resolvedAt
        FROM hostel_maintenance_requests m JOIN users u ON u.id=m.student_user_id
        JOIN hostel_rooms r ON r.id=m.room_id JOIN hostel_buildings b ON b.id=r.building_id
        WHERE m.institution_id=? ${isStudent?"AND m.student_user_id=?":""}
        ORDER BY CASE m.priority WHEN 'urgent' THEN 0 WHEN 'high' THEN 1 WHEN 'normal' THEN 2 ELSE 3 END,m.created_at DESC LIMIT 300`)
        .all(...(isStudent?[institutionId,req.user.id]:[institutionId]));
      const canSubmit=isStudent&&Boolean(database.prepare(`SELECT 1 FROM hostel_bed_allocations a JOIN hostel_applications h ON h.id=a.application_id
        WHERE a.institution_id=? AND h.student_user_id=? AND a.status='allocated' AND a.checked_out_at IS NULL LIMIT 1`).get(institutionId,req.user.id));
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,requests,canSubmit,canManage:["institution_admin","warden"].includes(member.role)});
    }catch(error){next(error);}
  });

  app.post("/api/institutions/hostel-maintenance",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=String(req.body?.institutionId||""),category=String(req.body?.category||""),description=String(req.body?.description||"").trim(),priority=String(req.body?.priority||"normal");
      const member=getHostelMembership(req,institutionId,["student"]);
      if(!member)return res.status(403).json({success:false,message:"Only an active hostel resident can submit a maintenance request."});
      if(!["electrical","plumbing","cleaning","furniture","security","internet","other"].includes(category)||description.length<10||description.length>1200||!["low","normal","high","urgent"].includes(priority))
        return res.status(400).json({success:false,message:"Choose a valid maintenance category and priority, and describe the issue in at least 10 characters."});
      database.exec("BEGIN IMMEDIATE");
      let allocation;
      const timestamp=new Date().toISOString(),id=crypto.randomUUID();
      try{
        allocation=database.prepare(`SELECT a.id AS allocationId,a.application_id AS applicationId,a.room_id AS roomId
          FROM hostel_bed_allocations a JOIN hostel_applications h ON h.id=a.application_id
          WHERE a.institution_id=? AND h.student_user_id=? AND a.status='allocated' AND a.checked_out_at IS NULL
          ORDER BY a.updated_at DESC LIMIT 1`).get(institutionId,req.user.id);
        if(!allocation){database.exec("ROLLBACK");return res.status(409).json({success:false,message:"An active hostel bed allocation is required to submit a maintenance request."});}
        database.prepare(`INSERT INTO hostel_maintenance_requests(id,institution_id,application_id,allocation_id,room_id,student_user_id,category,description,priority,status,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,'submitted',?,?)`).run(id,institutionId,allocation.applicationId,allocation.allocationId,allocation.roomId,req.user.id,category,description,priority,timestamp,timestamp);
        addHostelOperationsAudit(institutionId,allocation.applicationId,req.user.id,"maintenance_requested",JSON.stringify({requestId:id,category,priority}));
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      res.setHeader("Cache-Control","private, no-store");res.status(201).json({success:true,request:{id,institutionId,category,description,priority,status:"submitted",createdAt:timestamp}});
    }catch(error){next(error);}
  });

  app.patch("/api/institutions/hostel-maintenance/:id",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const request=database.prepare("SELECT id,institution_id AS institutionId,application_id AS applicationId,status FROM hostel_maintenance_requests WHERE id=?").get(String(req.params.id||""));
      if(!request)return res.status(404).json({success:false,message:"Maintenance request was not found."});
      if(!getHostelMembership(req,request.institutionId,["institution_admin","warden"]))return res.status(403).json({success:false,message:"An active hostel administrator or warden is required to update maintenance requests."});
      const status=String(req.body?.status||""),reviewNote=String(req.body?.reviewNote||"").trim();
      if(!["acknowledged","in_progress","resolved","rejected"].includes(status)||reviewNote.length<3||reviewNote.length>500)
        return res.status(400).json({success:false,message:"Choose a valid maintenance status and provide a review note."});
      if(["resolved","rejected"].includes(request.status))return res.status(409).json({success:false,message:"A closed maintenance request cannot be changed."});
      const timestamp=new Date().toISOString();
      database.exec("BEGIN IMMEDIATE");
      try{
        const updated=database.prepare("UPDATE hostel_maintenance_requests SET status=?,review_note=?,reviewed_by=?,updated_at=?,resolved_at=? WHERE id=? AND status=?")
          .run(status,reviewNote,req.user.id,timestamp,["resolved","rejected"].includes(status)?timestamp:null,request.id,request.status);
        if(updated.changes!==1){database.exec("ROLLBACK");return res.status(409).json({success:false,message:"The maintenance request changed; refresh the queue and try again."});}
        addHostelOperationsAudit(request.institutionId,request.applicationId,req.user.id,"maintenance_status_changed",JSON.stringify({requestId:request.id,fromStatus:request.status,toStatus:status,reviewNote}));
        database.exec("COMMIT");
      }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,status,updatedAt:timestamp});
    }catch(error){next(error);}
  });

  registerInstitutionModules({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionHR({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionOperations({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, encryptValue: value => jsonEncrypt(value,key), decryptValue: value => jsonDecrypt(value,key) });
  registerParentPortal({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionFeeRefunds({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionFeeWaivers({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionStudentLifecycle({ app, database, studentLifecycleRepository, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, getInstitutionMembershipAsync: (userId, institutionId) => institutionAccessRepository.getMembership(userId, institutionId), hasInstitutionFeature });
  registerInstitutionStudentInvitations({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, getInstitutionMembershipAsync: (userId, institutionId) => institutionAccessRepository.getMembership(userId, institutionId), hasInstitutionFeature, logEvent });
  registerInstitutionQueue({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionTransport({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionLibrary({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionExaminations({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionExamServices({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionGrievances({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionCertificates({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionFeeGateway({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionReports({ app, database, requireAuth, requireMfaProduction, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionCalendar({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionSchoolPosts({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, hasInstitutionFeature });
  registerInstitutionPartnership({ app, database, requireAuth, enforceSameOrigin });
  registerSchoolRegistration({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, encrypt: value => jsonEncrypt(value,key), decrypt: value => jsonDecrypt(value,key), logEvent });
  registerStudentAdmissions({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, getInstitutionMembership, getInstitutionMembershipAsync: (userId, institutionId) => institutionAccessRepository.getMembership(userId, institutionId), encrypt: value => jsonEncrypt(value,key), decrypt: value => jsonDecrypt(value,key) });
  registerScholarshipTracker({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin, encrypt: value => jsonEncrypt(value,key), decrypt: value => jsonDecrypt(value,key) });
  registerSecureIdMonetization({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin });
  registerSecureIdEntitlements({ app, database, requireAuth, requireMfaProduction, enforceSameOrigin });

  console.log(JSON.stringify({
    level:"info",
    event:"production_features_registered",
    encryptedDocumentStorage:true,
    identityPersistence:true,
    documentMaxBytes:MAX_DOCUMENT_BYTES
  }));
}
