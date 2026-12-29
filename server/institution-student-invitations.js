import crypto from "node:crypto";

const clean=(value,max=240)=>String(value??"").trim().slice(0,max);
const fail=(res,status,message,code)=>res.status(status).json({success:false,message,...(code?{code}:{})});
const validEmail=email=>email.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&!/[<>]/.test(email);

export function registerInstitutionStudentInvitations({app,database,requireAuth,requireMfaProduction,enforceSameOrigin,getInstitutionMembershipAsync,hasInstitutionFeature,logEvent}){
 database.exec(`
  CREATE TABLE IF NOT EXISTS institution_student_invitations(
   id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
   email TEXT NOT NULL,token_hash TEXT NOT NULL UNIQUE,invited_by TEXT NOT NULL REFERENCES users(id),
   program TEXT NOT NULL,department TEXT NOT NULL DEFAULT '',academic_year TEXT NOT NULL,
   course_id TEXT,expires_at TEXT NOT NULL,accepted_at TEXT,revoked_at TEXT,created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_student_invites_institution ON institution_student_invitations(institution_id,created_at DESC);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_student_invites_pending ON institution_student_invitations(institution_id,email) WHERE accepted_at IS NULL AND revoked_at IS NULL;
 `);
 const membership=async(req,res,institutionId)=>{
  const m=await getInstitutionMembershipAsync(req.user.id,institutionId);
  if(!m||m.status!=="active"||m.role!=="institution_admin"){fail(res,403,"Active Institution Admin access is required.");return null;}
  if(!hasInstitutionFeature(institutionId,"student_management")){fail(res,403,"Student management is not enabled for this institution.","FEATURE_NOT_ENTITLED");return null;}
  return m;
 };
 app.post("/api/institutions/:institutionId/student-invitations/bulk",enforceSameOrigin,requireAuth,requireMfaProduction,async(req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128);if(!await membership(req,res,institutionId))return;
   const raw=Array.isArray(req.body?.emails)?req.body.emails:[];
   const emails=[...new Set(raw.map(v=>clean(v,254).toLowerCase()).filter(Boolean))];
   const program=clean(req.body?.program,120),department=clean(req.body?.department,100),academicYear=clean(req.body?.academicYear,9),courseId=clean(req.body?.courseId,128);
   if(!emails.length||emails.length>5000)return fail(res,400,"Provide between 1 and 5,000 unique student email addresses.");
   if(emails.some(email=>!validEmail(email)))return fail(res,400,"One or more student email addresses are invalid.");
   if(!program||!/^20\d{2}-20\d{2}$/.test(academicYear))return fail(res,400,"Enter a program/class and valid academic year.");
   const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(institutionId);
   if(!institution)return fail(res,404,"Institution was not found.");
   if(courseId&&!database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=? AND academic_year=?").get(courseId,institutionId,academicYear))return fail(res,400,"Choose a course belonging to this institution and academic year.");
   const actorEmail=String(database.prepare("SELECT email FROM users WHERE id=?").get(req.user.id)?.email||"").toLowerCase();
   if(emails.includes(actorEmail)||(process.env.OWNER_EMAIL&&emails.includes(String(process.env.OWNER_EMAIL).trim().toLowerCase())))return fail(res,403,"Platform owner and inviting administrator accounts cannot be invited as students.");
   const now=new Date(),createdAt=now.toISOString(),expiresAt=new Date(now.getTime()+7*86400000).toISOString();
   const created=[],alreadyMembers=[];
   database.exec("BEGIN IMMEDIATE");
   try{
    for(const email of emails){
     const user=database.prepare("SELECT id FROM users WHERE lower(email)=?").get(email);
     if(user&&database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(institutionId,user.id)){alreadyMembers.push(email);continue;}
     const rawToken=crypto.randomBytes(32).toString("base64url"),tokenHash=crypto.createHash("sha256").update(rawToken).digest("hex"),id=crypto.randomUUID();
     database.prepare("UPDATE institution_student_invitations SET revoked_at=? WHERE institution_id=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL").run(createdAt,institutionId,email);
     database.prepare("INSERT INTO institution_student_invitations(id,institution_id,email,token_hash,invited_by,program,department,academic_year,course_id,expires_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,institutionId,email,tokenHash,req.user.id,program,department,academicYear,courseId||null,expiresAt,createdAt);
     created.push({id,email,expiresAt,acceptancePath:"/?page=college&studentToken="+encodeURIComponent(rawToken)});
    }
    database.exec("COMMIT");
   }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
   if(typeof logEvent==="function")logEvent(req.user.id,"INSTITUTION_STUDENT_INVITATIONS_CREATED",req);
   res.setHeader("Cache-Control","private, no-store");return res.status(201).json({success:true,created,alreadyMembers,expiresAt,createdCount:created.length,alreadyMemberCount:alreadyMembers.length});
  }catch(error){next(error);}
 });
 app.post("/api/institutions/student-invitations/accept",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
  try{
   const token=clean(req.body?.token,128),email=String(database.prepare("SELECT email FROM users WHERE id=?").get(req.user.id)?.email||"").trim().toLowerCase();
   if(token.length<32)return fail(res,400,"This student invitation link is invalid.");
   const verified=database.prepare("SELECT verified_at FROM email_verification_state WHERE user_id=?").get(req.user.id);
   if(!verified?.verified_at)return fail(res,403,"Verify your SecureID email before accepting a student invitation.","STUDENT_EMAIL_NOT_VERIFIED");
   if(process.env.OWNER_EMAIL&&email===String(process.env.OWNER_EMAIL).trim().toLowerCase())return fail(res,403,"Platform Owner cannot accept a student invitation.","PLATFORM_OWNER_ISOLATED");
   const tokenHash=crypto.createHash("sha256").update(token).digest("hex"),now=new Date().toISOString();
   const invite=database.prepare("SELECT * FROM institution_student_invitations WHERE token_hash=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?").get(tokenHash,email,now);
   if(!invite)return fail(res,404,"This invitation is invalid, expired, revoked, or belongs to another email account.");
   if(!hasInstitutionFeature(invite.institution_id,"student_management"))return fail(res,403,"Student management is not enabled for this institution.");
   const institution=database.prepare("SELECT id,name FROM institutions WHERE id=?").get(invite.institution_id);
   if(!institution)return fail(res,404,"Institution was not found.");
   const membershipId=crypto.randomUUID(),nowAt=now;
   database.exec("BEGIN IMMEDIATE");
   try{
    const fresh=database.prepare("SELECT * FROM institution_student_invitations WHERE id=? AND token_hash=? AND lower(email)=? AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at>?").get(invite.id,tokenHash,email,now);
    if(!fresh)throw new Error("This invitation has already been used or is no longer valid.");
    if(database.prepare("SELECT id FROM institution_memberships WHERE institution_id=? AND user_id=?").get(fresh.institution_id,req.user.id))throw new Error("Your account already has a membership in this institution.");
    database.prepare("INSERT INTO institution_memberships(id,institution_id,user_id,role,status,created_at,updated_at) VALUES(?,?,?,'student','active',?,?)").run(membershipId,fresh.institution_id,req.user.id,nowAt,nowAt);
    database.prepare("INSERT INTO institution_student_profiles(institution_id,user_id,department,program,academic_year,status,created_at,updated_at) VALUES(?,?,?,?,?,'active',?,?)").run(fresh.institution_id,req.user.id,fresh.department,fresh.program,fresh.academic_year,nowAt,nowAt);
    if(fresh.course_id){
     const course=database.prepare("SELECT id FROM institution_courses WHERE id=? AND institution_id=? AND academic_year=?").get(fresh.course_id,fresh.institution_id,fresh.academic_year);
     if(course)database.prepare("INSERT INTO institution_course_enrollments(id,institution_id,course_id,student_user_id,status,enrolled_at,created_by,updated_at) VALUES(?,?,?,?,'enrolled',?,?,?)").run(crypto.randomUUID(),fresh.institution_id,fresh.course_id,req.user.id,nowAt,fresh.invited_by,nowAt);
    }
    database.prepare("INSERT INTO institution_membership_audit(id,institution_id,membership_id,actor_user_id,target_user_id,action,to_role,to_status,created_at) VALUES(?,?,?,?,?,'student_invitation_accepted','student','active',?)").run(crypto.randomUUID(),fresh.institution_id,membershipId,fresh.invited_by,req.user.id,nowAt);
    const consumed=database.prepare("UPDATE institution_student_invitations SET accepted_at=? WHERE id=? AND accepted_at IS NULL AND revoked_at IS NULL").run(nowAt,fresh.id);
    if(!consumed.changes)throw new Error("Student invitation was already consumed.");
    database.exec("COMMIT");
   }catch(error){try{database.exec("ROLLBACK");}catch{}return fail(res,409,error.message||"Invitation could not be accepted.");}
   if(typeof logEvent==="function")logEvent(req.user.id,"INSTITUTION_STUDENT_INVITATION_ACCEPTED",req);
   res.setHeader("Cache-Control","private, no-store");return res.status(201).json({success:true,membership:{membershipId,institutionId:institution.id,institutionName:institution.name,role:"student",status:"active"}});
  }catch(error){next(error);}
 });
 app.get("/api/institutions/:institutionId/student-invitations",requireAuth,requireMfaProduction,async(req,res,next)=>{
  try{const institutionId=clean(req.params.institutionId,128);if(!await membership(req,res,institutionId))return;
   const invitations=database.prepare("SELECT id,email,program,department,academic_year AS academicYear,expires_at AS expiresAt,accepted_at AS acceptedAt,revoked_at AS revokedAt,created_at AS createdAt FROM institution_student_invitations WHERE institution_id=? ORDER BY created_at DESC LIMIT 500").all(institutionId);
   res.setHeader("Cache-Control","private, no-store");return res.json({success:true,invitations});
  }catch(error){next(error);}
 });
 app.delete("/api/institutions/:institutionId/student-invitations/:invitationId",enforceSameOrigin,requireAuth,requireMfaProduction,async(req,res,next)=>{
  try{const institutionId=clean(req.params.institutionId,128);if(!await membership(req,res,institutionId))return;
   const result=database.prepare("UPDATE institution_student_invitations SET revoked_at=? WHERE id=? AND institution_id=? AND accepted_at IS NULL AND revoked_at IS NULL").run(new Date().toISOString(),clean(req.params.invitationId,128),institutionId);
   if(!result.changes)return fail(res,404,"A pending student invitation was not found.");
   return res.json({success:true,revoked:true});
  }catch(error){next(error);}
 });
}
