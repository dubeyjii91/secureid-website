import crypto from "node:crypto";

const clean=(value,max=240)=>String(value??"").trim().slice(0,max);
const fail=(res,status,message)=>res.status(status).json({success:false,message});
const now=()=>new Date().toISOString();
const id=()=>crypto.randomUUID();

export function registerInstitutionStudentLifecycle({app,database,studentLifecycleRepository,requireAuth,requireMfaProduction,enforceSameOrigin,getInstitutionMembership,getInstitutionMembershipAsync = async (userId,institutionId) => getInstitutionMembership(userId,institutionId),hasInstitutionFeature}){
 database.exec(`
  CREATE TABLE IF NOT EXISTS institution_student_guardians(
   id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
   student_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
   full_name TEXT NOT NULL,relationship TEXT NOT NULL CHECK(relationship IN ('parent','guardian','spouse','sibling','other')),
   email TEXT,phone TEXT,is_primary INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0,1)),
   created_by TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL,updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_student_guardians_student ON institution_student_guardians(institution_id,student_user_id);
  CREATE UNIQUE INDEX IF NOT EXISTS idx_student_guardians_primary ON institution_student_guardians(institution_id,student_user_id) WHERE is_primary=1;
  CREATE TABLE IF NOT EXISTS institution_student_status_history(
   id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
   student_user_id TEXT NOT NULL REFERENCES users(id),from_status TEXT NOT NULL,to_status TEXT NOT NULL,
   reason TEXT NOT NULL,actor_user_id TEXT NOT NULL REFERENCES users(id),changed_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_student_status_history_student ON institution_student_status_history(institution_id,student_user_id,changed_at DESC);
  CREATE TABLE IF NOT EXISTS institution_student_promotions(
   id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
   student_user_id TEXT NOT NULL REFERENCES users(id),from_program TEXT,from_academic_year TEXT,
   to_program TEXT NOT NULL,to_academic_year TEXT NOT NULL,
   actor_user_id TEXT NOT NULL REFERENCES users(id),created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_student_promotions_student ON institution_student_promotions(institution_id,student_user_id,created_at DESC);
  CREATE TABLE IF NOT EXISTS institution_student_lifecycle_audit(
   id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
   student_user_id TEXT NOT NULL REFERENCES users(id),actor_user_id TEXT NOT NULL REFERENCES users(id),
   action TEXT NOT NULL,entity_id TEXT,details_json TEXT NOT NULL,created_at TEXT NOT NULL
  );
 `);
 async function member(req,res,institutionId,roles){
  const m=await getInstitutionMembershipAsync(req.user.id,institutionId);
  if(!m||m.status!=="active"||!roles.includes(m.role)){fail(res,403,"Your institution role does not allow this student record action.");return null;}
  if(!hasInstitutionFeature(institutionId,"student_management")){fail(res,403,"Student management is not enabled.");return null;}
  return m;
 }
 function validateGuardian(body){
  const fullName=clean(body?.fullName,120),relationship=clean(body?.relationship,20),email=clean(body?.email,254).toLowerCase(),phone=clean(body?.phone,30).replace(/[\s()-]/g,"");
  const isPrimary=body?.isPrimary===true||body?.isPrimary===1;
  if(fullName.length<2)return {error:"Enter the guardian's full name."};
  if(!["parent","guardian","spouse","sibling","other"].includes(relationship))return {error:"Choose a valid relationship."};
  if(email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return {error:"Enter a valid guardian email address."};
  if(phone&&!/^\+?[0-9]{7,15}$/.test(phone))return {error:"Enter a valid guardian phone number."};
  if(!email&&!phone)return {error:"Enter at least one guardian contact method: email or phone."};
  return {fullName,relationship,email:email||null,phone:phone||null,isPrimary:isPrimary?1:0};
 }


 app.post("/api/institutions/:institutionId/students/promote-bulk",enforceSameOrigin,requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128);
   if(!await member(req,res,institutionId,["institution_admin"]))return;
   const rawIds=req.body?.studentUserIds,targetProgram=clean(req.body?.targetProgram,120),targetAcademicYear=clean(req.body?.targetAcademicYear,9);
   if(!Array.isArray(rawIds)||rawIds.length<1||rawIds.length>500)return fail(res,400,"Select between 1 and 500 students for one promotion batch.");
   const studentUserIds=rawIds.map(value=>clean(value,128));
   if(studentUserIds.some(value=>!value)||new Set(studentUserIds).size!==studentUserIds.length)return fail(res,400,"Each student must be selected once.");
   const yearMatch=/^(20\d{2})-(20\d{2})$/.exec(targetAcademicYear);
   if(targetProgram.length<2||!yearMatch||Number(yearMatch[2])!==Number(yearMatch[1])+1)return fail(res,400,"Enter a valid next program/class and academic year such as 2027-2028.");
   database.exec("BEGIN IMMEDIATE");
   try{
    const placeholders=studentUserIds.map(()=>"?").join(",");
    const rows=database.prepare(`SELECT m.user_id AS studentUserId,p.program,p.academic_year AS academicYear,p.department
      FROM institution_memberships m
      JOIN institution_student_profiles p ON p.institution_id=m.institution_id AND p.user_id=m.user_id
      WHERE m.institution_id=? AND m.role='student' AND m.status='active' AND p.status='active'
        AND m.user_id IN (${placeholders})`).all(institutionId,...studentUserIds);
    if(rows.length!==studentUserIds.length){database.exec("ROLLBACK");return fail(res,409,"Every selected student must have an active student profile in this institution. No records were changed.");}
    const sourcePrograms=new Set(rows.map(row=>clean(row.program,120)));
    const sourceYears=new Set(rows.map(row=>clean(row.academicYear,9)));
    if(sourcePrograms.size!==1||sourceYears.size!==1){database.exec("ROLLBACK");return fail(res,409,"Bulk promotion must contain students from one current class/program and academic year. No records were changed.");}
    const fromProgram=rows[0].program||"",fromAcademicYear=rows[0].academicYear||"";
    if(fromProgram===targetProgram&&fromAcademicYear===targetAcademicYear){database.exec("ROLLBACK");return fail(res,409,"The target class/program and academic year are unchanged.");}
    const timestamp=now();
    const updateProfile=database.prepare("UPDATE institution_student_profiles SET program=?,academic_year=?,updated_at=? WHERE institution_id=? AND user_id=? AND status='active'");
    const insertPromotion=database.prepare("INSERT INTO institution_student_promotions(id,institution_id,student_user_id,from_program,from_academic_year,to_program,to_academic_year,actor_user_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)");
    const insertAudit=database.prepare("INSERT INTO institution_student_lifecycle_audit(id,institution_id,student_user_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)");
    for(const row of rows){
      updateProfile.run(targetProgram,targetAcademicYear,timestamp,institutionId,row.studentUserId);
      const promotionId=id();
      insertPromotion.run(promotionId,institutionId,row.studentUserId,row.program||null,row.academicYear||null,targetProgram,targetAcademicYear,req.user.id,timestamp);
      insertAudit.run(id(),institutionId,row.studentUserId,req.user.id,"student_bulk_promoted",promotionId,JSON.stringify({fromProgram:row.program,fromAcademicYear:row.academicYear,toProgram:targetProgram,toAcademicYear:targetAcademicYear}),timestamp);
    }
    database.exec("COMMIT");
    return res.status(200).json({success:true,promotedCount:rows.length,fromProgram,fromAcademicYear,toProgram:targetProgram,toAcademicYear:targetAcademicYear});
   }catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
  }catch(error){next(error);}
 });
 app.get("/api/institutions/:institutionId/students/:userId/guardians",requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128),studentUserId=clean(req.params.userId,128);
   const m=await member(req,res,institutionId,["institution_admin","reviewer","read_only","student"]);if(!m)return;
   const membership=await studentLifecycleRepository.findActiveStudent(institutionId,studentUserId);if(!membership)return fail(res,404,"Student membership was not found.");
   if(m.role==="student"&&(req.user.id!==studentUserId||membership.status!=="active"))return fail(res,403,"Students can only view their own guardian contacts while their membership is active.");
   const guardians=await studentLifecycleRepository.listGuardians(institutionId,studentUserId);
   res.setHeader("Cache-Control","private, no-store");return res.json({success:true,guardians,canManage:m.role==="institution_admin"});
  }catch(error){next(error);}
 });

 app.post("/api/institutions/:institutionId/students/:userId/guardians",enforceSameOrigin,requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128),studentUserId=clean(req.params.userId,128);
   if(!await member(req,res,institutionId,["institution_admin"]))return;
   if(!await studentLifecycleRepository.findActiveStudent(institutionId,studentUserId))return fail(res,404,"Student membership was not found.");
   const value=validateGuardian(req.body);if(value.error)return fail(res,400,value.error);
   const guardianId=id(),timestamp=now();
   await studentLifecycleRepository.createGuardian({guardianId,auditId:id(),institutionId,studentUserId,actorUserId:req.user.id,value,timestamp});
   return res.status(201).json({success:true,guardian:{id:guardianId,...value,createdAt:timestamp,updatedAt:timestamp}});
  }catch(error){if(String(error.message||"").includes("UNIQUE constraint failed"))return fail(res,409,"This student already has a primary guardian. Edit the existing primary contact first.");next(error);}
 });

 app.patch("/api/institutions/:institutionId/students/:userId/guardians/:guardianId",enforceSameOrigin,requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128),studentUserId=clean(req.params.userId,128),guardianId=clean(req.params.guardianId,128);
   if(!await member(req,res,institutionId,["institution_admin"]))return;
   const value=validateGuardian(req.body);if(value.error)return fail(res,400,value.error);
   const timestamp=now();
   const changed=await studentLifecycleRepository.updateGuardian({guardianId,auditId:id(),institutionId,studentUserId,actorUserId:req.user.id,value,timestamp});
   if(!changed.changes)return fail(res,404,"Guardian contact was not found.");
   return res.json({success:true,guardian:{id:guardianId,...value,updatedAt:timestamp}});
  }catch(error){if(String(error.message||"").includes("UNIQUE constraint failed"))return fail(res,409,"This student already has a primary guardian.");next(error);}
 });

 app.delete("/api/institutions/:institutionId/students/:userId/guardians/:guardianId",enforceSameOrigin,requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128),studentUserId=clean(req.params.userId,128),guardianId=clean(req.params.guardianId,128);
   if(!await member(req,res,institutionId,["institution_admin"]))return;
   const changed=await studentLifecycleRepository.deleteGuardian({guardianId,auditId:id(),institutionId,studentUserId,actorUserId:req.user.id,timestamp:now()});
   if(!changed.changes)return fail(res,404,"Guardian contact was not found.");
   return res.json({success:true});
  }catch(error){next(error);}
 });

 app.get("/api/institutions/:institutionId/students/:userId/status-history",requireAuth,requireMfaProduction,async (req,res,next)=>{
  try{
   const institutionId=clean(req.params.institutionId,128),studentUserId=clean(req.params.userId,128);
   const m=await member(req,res,institutionId,["institution_admin","reviewer","read_only","student"]);if(!m)return;
   const membership=await studentLifecycleRepository.findActiveStudent(institutionId,studentUserId);if(!membership)return fail(res,404,"Student membership was not found.");
   if(m.role==="student"&&(req.user.id!==studentUserId||membership.status!=="active"))return fail(res,403,"Students can only view their own status history while their membership is active.");
   const history=await studentLifecycleRepository.listStatusHistory(institutionId,studentUserId);
   res.setHeader("Cache-Control","private, no-store");return res.json({success:true,history});
  }catch(error){next(error);}
 });
}
