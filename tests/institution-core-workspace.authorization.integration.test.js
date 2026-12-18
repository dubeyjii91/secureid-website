import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { DatabaseSync } from "node:sqlite";
import { registerInstitutionModules } from "../server/institution-modules.js";

async function setup(t) {
  const database = new DatabaseSync(":memory:");
  database.exec(`
    PRAGMA foreign_keys=ON;
    CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE);
    CREATE TABLE institutions(id TEXT PRIMARY KEY,name TEXT NOT NULL,created_at TEXT NOT NULL);
    CREATE TABLE institution_subscriptions(institution_id TEXT PRIMARY KEY,plan_key TEXT NOT NULL,status TEXT NOT NULL,features_json TEXT,starts_at TEXT,ends_at TEXT,updated_at TEXT);
    CREATE TABLE institution_memberships(id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,user_id TEXT NOT NULL,role TEXT NOT NULL,status TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);
    INSERT INTO users VALUES
      ('admin','admin@example.test'),('reviewer','reviewer@example.test'),
      ('reader','reader@example.test'),('student','student@example.test'),
      ('student2','student2@example.test'),('other-admin','other@example.test');
    INSERT INTO institutions VALUES
      ('college-a','College A','2026-01-01T00:00:00.000Z'),
      ('college-b','College B','2026-01-01T00:00:00.000Z');
    INSERT INTO institution_subscriptions VALUES
      ('college-a','pilot','pilot','["student_management","staff_management","academics","finance"]',NULL,NULL,CURRENT_TIMESTAMP),
      ('college-b','pilot','pilot','["student_management","staff_management","academics"]',NULL,NULL,CURRENT_TIMESTAMP);
    INSERT INTO institution_memberships(id,institution_id,user_id,role,status) VALUES
      ('a-admin','college-a','admin','institution_admin','active'),
      ('a-reviewer','college-a','reviewer','reviewer','active'),
      ('a-reader','college-a','reader','read_only','active'),
      ('a-student','college-a','student','student','active'),
      ('a-student2','college-a','student2','student','active'),
      ('b-admin','college-b','other-admin','institution_admin','active');
  `);
  const app = express();
  app.use(express.json());
  app.use((req,res,next)=>{req.user={id:req.get("x-user")||"",mfaVerified:true};next();});
  const pass=(req,res,next)=>next();
  const membership=(userId,institutionId)=>database.prepare(
    "SELECT role,status FROM institution_memberships WHERE user_id=? AND institution_id=?"
  ).get(userId,institutionId)||null;
  const feature=(institutionId,name)=>{
    const row=database.prepare("SELECT features_json FROM institution_subscriptions WHERE institution_id=? AND status IN ('pilot','active')").get(institutionId);
    let features=[];try{features=JSON.parse(row?.features_json||"[]");}catch{}
    return features.includes(name);
  };
  registerInstitutionModules({app,database,requireAuth:(req,res,next)=>req.user.id?next():res.status(401).end(),
    requireMfaProduction:pass,enforceSameOrigin:pass,getInstitutionMembership:membership,hasInstitutionFeature:feature});
  app.use((error,req,res,next)=>res.status(500).json({success:false,message:error.message}));
  const server=app.listen(0,"127.0.0.1");
  await new Promise(resolve=>server.once("listening",resolve));
  const request=(user,path,options={})=>fetch("http://127.0.0.1:"+server.address().port+path,{
    ...options,headers:{"content-type":"application/json","x-user":user,...(options.headers||{})}
  });
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));database.close();});
  return {database,request};
}

test("student directory is tenant-scoped and read-only roles cannot mutate student records",async t=>{
  const {database,request}=await setup(t);
  for(const user of ["admin","reviewer","reader"]){
    const response=await request(user,"/api/institutions/college-a/students");
    assert.equal(response.status,200,user+" can read the directory");
    assert.equal((await response.json()).students.length,2);
  }
  for(const user of ["student","other-admin"]){
    const response=await request(user,"/api/institutions/college-a/students");
    assert.equal(response.status,403,user+" cannot read another institution's directory");
  }
  const denied=await request("reviewer","/api/institutions/college-a/students/student",{method:"PUT",body:JSON.stringify({
    studentNumber:"A-001",department:"AIML",program:"B.Tech",academicYear:"2026-2027",status:"active"
  })});
  assert.equal(denied.status,403,"reviewer must not mutate student records");
  const studentDenied=await request("student","/api/institutions/college-a/students/student2",{method:"PUT",body:JSON.stringify({status:"suspended",statusReason:"Self suspension request"})});
  assert.equal(studentDenied.status,403);
  const crossTenant=await request("admin","/api/institutions/college-a/students/other-admin",{method:"PUT",body:JSON.stringify({status:"suspended",statusReason:"Cross tenant test"})});
  assert.equal(crossTenant.status,404);
  const updated=await request("admin","/api/institutions/college-a/students/student",{method:"PUT",body:JSON.stringify({
    studentNumber:"A-001",department:"AIML",program:"B.Tech",academicYear:"2026-2027",status:"active"
  })});
  assert.equal(updated.status,200);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_operations_audit WHERE entity_type='student'").get().n,1);
});

test("principal can atomically enroll existing SecureID accounts with tenant and role guards",async t=>{
  const {database,request}=await setup(t);
  database.prepare("INSERT INTO users(id,email) VALUES(?,?)").run("new-student","new.student@example.test");
  database.prepare("INSERT INTO users(id,email) VALUES(?,?)").run("new-student-2","new.student2@example.test");
  const courseResponse=await request("admin","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({
    courseCode:"CLS3A",title:"Class 3",department:"Section A",academicYear:"2026-2027"
  })});
  assert.equal(courseResponse.status,201,await courseResponse.clone().text());
  const courseId=(await courseResponse.json()).course.id;
  const denied=await request("reviewer","/api/institutions/college-a/students/enroll",{method:"POST",body:JSON.stringify({
    emails:["new.student@example.test"],program:"Class 3",academicYear:"2026-2027"
  })});
  assert.equal(denied.status,403);
  const unknown=await request("admin","/api/institutions/college-a/students/enroll",{method:"POST",body:JSON.stringify({
    emails:["new.student@example.test","missing@example.test"],program:"Class 3",academicYear:"2026-2027"
  })});
  assert.equal(unknown.status,404);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_memberships WHERE user_id='new-student' AND institution_id='college-a'").get().n,0,"unknown email must not partially enroll known users");
  const duplicate=await request("admin","/api/institutions/college-a/students/enroll",{method:"POST",body:JSON.stringify({
    emails:["new.student@example.test","new.student@example.test"],program:"Class 3",academicYear:"2026-2027"
  })});
  assert.equal(duplicate.status,400);
  const created=await request("admin","/api/institutions/college-a/students/enroll",{method:"POST",body:JSON.stringify({
    emails:["NEW.STUDENT@example.test","new.student2@example.test"],program:"Class 3",department:"Section A",academicYear:"2026-2027",courseId
  })});
  assert.equal(created.status,201,await created.clone().text());
  assert.equal((await created.json()).enrolledCount,2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_memberships WHERE institution_id='college-a' AND role='student' AND status='active'").get().n,4);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_student_profiles WHERE institution_id='college-a' AND program='Class 3' AND academic_year='2026-2027'").get().n,2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_operations_audit WHERE action='student_enrolled'").get().n,2);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_course_enrollments WHERE institution_id='college-a' AND course_id=? AND status='enrolled'").get(courseId).n,2,"bulk student enrollment must link both students to the selected class/course");
  const visibleCourses=await request("admin","/api/institutions/college-a/courses");
  assert.equal(visibleCourses.status,200);
  const studentCourses=await request("student","/api/institutions/college-a/courses");
  assert.equal(studentCourses.status,200);
  assert.deepEqual((await studentCourses.json()).courses.map(row=>row.id),[],"pre-existing students must not gain course access through another student's enrollment");
  const newlyEnrolledCourses=await request("new-student","/api/institutions/college-a/courses");
  assert.equal(newlyEnrolledCourses.status,200);
  assert.deepEqual((await newlyEnrolledCourses.json()).courses.map(row=>row.id),[courseId],"newly enrolled student can see the linked class/course");
  const crossTenant=await request("other-admin","/api/institutions/college-a/students/enroll",{method:"POST",body:JSON.stringify({
    emails:["new.student@example.test"],program:"Class 4",academicYear:"2026-2027"
  })});
  assert.equal(crossTenant.status,403);
});

test("staff directory is read-only for reviewers while staff creation and status changes remain admin-only",async t=>{
  const {database,request}=await setup(t);
  for(const user of ["admin","reviewer","reader"]){
    const response=await request(user,"/api/institutions/college-a/staff");
    assert.equal(response.status,200);
  }
  const denied=await request("reviewer","/api/institutions/college-a/staff",{method:"POST",body:JSON.stringify({fullName:"New Staff",email:"new@example.test"})});
  assert.equal(denied.status,403);
  const created=await request("admin","/api/institutions/college-a/staff",{method:"POST",body:JSON.stringify({
    fullName:"Synthetic Staff",email:"staff@example.test",employeeCode:"EMP-001",department:"Academics",designation:"Teacher"
  })});
  assert.equal(created.status,201,await created.clone().text());
  const staff=(await created.json()).staff;
  database.prepare("INSERT INTO institution_staff(id,institution_id,full_name,email,employee_code,department,designation,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)").run("foreign-staff","college-b","Foreign Staff","foreign@example.test","FOREIGN-001","Academics","Teacher","active","other-admin",new Date().toISOString(),new Date().toISOString());
  const crossTenant=await request("admin","/api/institutions/college-a/staff/foreign-staff",{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(crossTenant.status,404);
  const reviewerUpdate=await request("reviewer","/api/institutions/college-a/staff/"+staff.id,{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(reviewerUpdate.status,403);
  const profileUpdate=await request("admin","/api/institutions/college-a/staff/"+staff.id,{method:"PATCH",body:JSON.stringify({
    fullName:"Updated Staff Name",email:"updated.staff@example.test",employeeCode:"EMP-002",department:"Science",designation:"Senior Teacher"
  })});
  assert.equal(profileUpdate.status,200,await profileUpdate.clone().text());
  const updatedProfile=database.prepare("SELECT full_name,email,employee_code,department,designation FROM institution_staff WHERE id=?").get(staff.id);
  assert.deepEqual({...updatedProfile},{full_name:"Updated Staff Name",email:"updated.staff@example.test",employee_code:"EMP-002",department:"Science",designation:"Senior Teacher"});
  const invalidEmail=await request("admin","/api/institutions/college-a/staff/"+staff.id,{method:"PATCH",body:JSON.stringify({email:"not-an-email"})});
  assert.equal(invalidEmail.status,400);
  const adminUpdate=await request("admin","/api/institutions/college-a/staff/"+staff.id,{method:"PATCH",body:JSON.stringify({status:"inactive"})});
  assert.equal(adminUpdate.status,200);
  assert.equal(database.prepare("SELECT status FROM institution_staff WHERE id=?").get(staff.id).status,"inactive");
  assert.ok(database.prepare("SELECT COUNT(*) AS n FROM institution_operations_audit WHERE entity_type='staff' AND entity_id=?").get(staff.id).n>=3);
});

test("student academic reads expose only enrolled courses and academic writes are admin-only",async t=>{
  const {database,request}=await setup(t);
  const course=await request("admin","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({
    courseCode:"AIML101",title:"Introduction to AI",academicYear:"2026-2027"
  })});
  assert.equal(course.status,201);
  const courseId=(await course.json()).course.id;
  const enrolled=await request("admin","/api/institutions/college-a/enrollments",{method:"POST",body:JSON.stringify({
    courseId,studentUserId:"student"
  })});
  assert.equal(enrolled.status,201);
  const own=await request("student","/api/institutions/college-a/courses");
  assert.equal(own.status,200);
  assert.deepEqual((await own.json()).courses.map(row=>row.id),[courseId]);
  const other=await request("student2","/api/institutions/college-a/courses");
  assert.equal(other.status,200);
  assert.equal((await other.json()).courses.length,0);
  const studentWrite=await request("student","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({
    courseCode:"HACK101",title:"Unauthorized course",academicYear:"2026-2027"
  })});
  assert.equal(studentWrite.status,403);
  const reviewerWrite=await request("reviewer","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({
    courseCode:"REV101",title:"Reviewer course",academicYear:"2026-2027"
  })});
  assert.equal(reviewerWrite.status,403);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_courses WHERE institution_id='college-a'").get().n,1);
});

test("institution overview is restricted to its active institution administrator",async t=>{
  const {request}=await setup(t);
  for(const user of ["reviewer","reader","student","other-admin"]){
    const response=await request(user,"/api/institutions/college-a/operations/overview");
    assert.equal(response.status,403,user+" must not access admin overview");
  }
  const response=await request("admin","/api/institutions/college-a/operations/overview");
  assert.equal(response.status,200);
  assert.equal(response.headers.get("cache-control"),"private, no-store");
});

test("attendance and assessment result selectors are backed by active course enrollment",async t=>{
 const {database,request}=await setup(t);
 const courseResponse=await request("admin","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({courseCode:"SCI101",title:"Science",academicYear:"2026-2027"})});
 assert.equal(courseResponse.status,201);const courseId=(await courseResponse.json()).course.id;
 const enrolled=await request("admin","/api/institutions/college-a/enrollments",{method:"POST",body:JSON.stringify({courseId,studentUserId:"student"})});
 assert.equal(enrolled.status,201);
 const attendanceUrl=`/api/institutions/college-a/courses/${courseId}/attendance`;
 const deniedAttendance=await request("admin",attendanceUrl,{method:"POST",body:JSON.stringify({studentUserId:"student2",date:"2026-12-14",status:"present"})});
 assert.equal(deniedAttendance.status,409);
 assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_attendance WHERE course_id=?").get(courseId).n,0);
 const allowedAttendance=await request("admin",attendanceUrl,{method:"POST",body:JSON.stringify({studentUserId:"student",date:"2026-12-14",status:"present"})});
 assert.equal(allowedAttendance.status,201);
 const attendance=database.prepare("SELECT student_user_id,status FROM institution_attendance WHERE course_id=?").get(courseId);
 assert.deepEqual({...attendance},{student_user_id:"student",status:"present"});
 const assessmentResponse=await request("admin",`/api/institutions/college-a/courses/${courseId}/assessments`,{method:"POST",body:JSON.stringify({title:"Science Test",examDate:"2026-12-14",totalMarks:50})});
 assert.equal(assessmentResponse.status,201);const assessment=(await assessmentResponse.json()).assessment;
 const list=await request("admin",`/api/institutions/college-a/courses/${courseId}/assessments`);
 assert.equal(list.status,200);const listed=(await list.json()).assessments[0];assert.equal(listed.courseId,courseId);
 const deniedResult=await request("admin",`/api/institutions/college-a/assessments/${assessment.id}/results/student2`,{method:"PUT",body:JSON.stringify({marksObtained:25})});
 assert.equal(deniedResult.status,409);
 assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_assessment_results WHERE assessment_id=?").get(assessment.id).n,0);
 const allowedResult=await request("admin",`/api/institutions/college-a/assessments/${assessment.id}/results/student`,{method:"PUT",body:JSON.stringify({marksObtained:42.5})});
 assert.equal(allowedResult.status,200);
 assert.equal(database.prepare("SELECT marks_hundredths FROM institution_assessment_results WHERE assessment_id=? AND student_user_id='student'").get(assessment.id).marks_hundredths,4250);
});


test("graduation and withdrawal offboard student access while retaining school records",async t=>{
  const {database,request}=await setup(t);
  database.exec(`
    CREATE TABLE institution_student_status_history(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,from_status TEXT NOT NULL,
      to_status TEXT NOT NULL,reason TEXT NOT NULL,actor_user_id TEXT NOT NULL,changed_at TEXT NOT NULL
    );
    CREATE TABLE institution_parent_links(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,parent_user_id TEXT NOT NULL,student_user_id TEXT NOT NULL,
      status TEXT NOT NULL,revoked_at TEXT
    );
    CREATE TABLE institution_review_submissions(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,student_user_id TEXT NOT NULL,document_id TEXT NOT NULL,
      status TEXT NOT NULL,file_access_consented_at TEXT,file_access_consent_version TEXT,file_access_expires_at TEXT,updated_at TEXT
    );
    CREATE TABLE institution_review_audit(
      id TEXT PRIMARY KEY,submission_id TEXT NOT NULL,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
      action TEXT NOT NULL,from_status TEXT,to_status TEXT,created_at TEXT NOT NULL
    );
    INSERT INTO institution_review_submissions VALUES('submission-retain-a','college-a','student','document-a','submitted','2026-12-18T00:00:00.000Z','college-review-file-v1','2027-01-17T00:00:00.000Z',NULL);
    CREATE TABLE institution_parent_portal_audit(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,parent_user_id TEXT NOT NULL,
      student_user_id TEXT NOT NULL,action TEXT NOT NULL,created_at TEXT NOT NULL
    );
    INSERT INTO institution_parent_links VALUES('parent-link-a','college-a','admin','student','active',NULL);
  `);
  const courseResponse=await request("admin","/api/institutions/college-a/courses",{method:"POST",body:JSON.stringify({courseCode:"RET101",title:"Retention Test",academicYear:"2026-2027"})});
  assert.equal(courseResponse.status,201);
  const courseId=(await courseResponse.json()).course.id;
  const enrollment=await request("admin","/api/institutions/college-a/enrollments",{method:"POST",body:JSON.stringify({courseId,studentUserId:"student"})});
  assert.equal(enrollment.status,201);
  const timestamp=new Date().toISOString();
  database.prepare("INSERT INTO institution_attendance(id,institution_id,course_id,student_user_id,attendance_date,status,marked_by,created_at,updated_at) VALUES(?,?,?,?,?,'present','admin',?,?)")
    .run("attendance-a","college-a",courseId,"student","2026-12-18",timestamp,timestamp);
  database.prepare("INSERT INTO institution_fee_invoices(id,institution_id,student_user_id,fee_head,amount_paise,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'unpaid','admin',?,?)")
    .run("invoice-a","college-a","student","Tuition",100000,timestamp,timestamp);
  database.prepare("INSERT INTO institution_assessments(id,institution_id,course_id,title,exam_date,total_marks_hundredths,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,'admin',?,?)")
    .run("assessment-a","college-a",courseId,"Final exam","2026-12-18",10000,timestamp,timestamp);
  database.prepare("INSERT INTO institution_assessment_results(id,institution_id,assessment_id,student_user_id,marks_hundredths,recorded_by,created_at,updated_at) VALUES(?,?,?,?,?,'admin',?,?)")
    .run("result-a","college-a","assessment-a","student",8500,timestamp,timestamp);

  const offboard=await request("admin","/api/institutions/college-a/students/student",{method:"PUT",body:JSON.stringify({
    studentNumber:"A-001",department:"AIML",program:"B.Tech",academicYear:"2026-2027",status:"graduated",statusReason:"Student completed the programme."
  })});
  assert.equal(offboard.status,200);
  assert.equal(database.prepare("SELECT status FROM institution_memberships WHERE institution_id='college-a' AND user_id='student'").get().status,"suspended");
  assert.equal(database.prepare("SELECT status FROM institution_course_enrollments WHERE course_id=? AND student_user_id='student'").get(courseId).status,"withdrawn");
  assert.equal(database.prepare("SELECT status FROM institution_parent_links WHERE id='parent-link-a'").get().status,"revoked");
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_parent_portal_audit WHERE action='parent_link_revoked'").get().n,1);
  const revokedFileConsent=database.prepare("SELECT file_access_consented_at,file_access_consent_version,file_access_expires_at FROM institution_review_submissions WHERE id='submission-retain-a'").get();
  assert.equal(revokedFileConsent.file_access_consented_at,null);
  assert.equal(revokedFileConsent.file_access_consent_version,null);
  assert.equal(revokedFileConsent.file_access_expires_at,null);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_review_audit WHERE action='student_file_access_revoked'").get().n,1);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_attendance WHERE id='attendance-a'").get().n,1);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_fee_invoices WHERE id='invoice-a'").get().n,1);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM institution_assessment_results WHERE id='result-a'").get().n,1);

  const summaryResponse=await request("admin","/api/institutions/college-a/students/student/offboarding");
  assert.equal(summaryResponse.status,200);
  assert.equal(summaryResponse.headers.get("cache-control"),"private, no-store");
  const deniedSummary=await request("reviewer","/api/institutions/college-a/students/student/offboarding");
  assert.equal(deniedSummary.status,403,"only the active institution administrator can read the offboarding summary");
  const summary=await summaryResponse.json();
  assert.equal(summary.retentionStatus,"retained");
  assert.equal(summary.automaticDeletion,false);
  assert.equal(summary.student.status,"graduated");
  assert.equal(summary.membershipStatus,"suspended");
  assert.equal(summary.records.courseEnrollments,1);
  assert.equal(summary.records.withdrawnCourseEnrollments,1);
  assert.equal(summary.records.attendance,1);
  assert.equal(summary.records.feeInvoices,1);
  assert.equal(summary.records.assessmentResults,1);
  assert.equal(summary.records.reviewSubmissions,1);
  assert.equal(summary.records.revokedParentLinks,1);
  assert.equal(summary.history.length,1);
  assert.equal(summary.history[0].details.fileConsentsRevoked,1);

  const reactivated=await request("admin","/api/institutions/college-a/students/student",{method:"PUT",body:JSON.stringify({
    studentNumber:"A-001",department:"AIML",program:"B.Tech",academicYear:"2026-2027",status:"active",statusReason:"Reactivated after correction."
  })});
  assert.equal(reactivated.status,200);
  assert.equal(database.prepare("SELECT status FROM institution_memberships WHERE institution_id='college-a' AND user_id='student'").get().status,"active");
  assert.equal(database.prepare("SELECT status FROM institution_course_enrollments WHERE course_id=? AND student_user_id='student'").get(courseId).status,"withdrawn","reactivation must not silently re-enroll courses");
  assert.equal(database.prepare("SELECT status FROM institution_parent_links WHERE id='parent-link-a'").get().status,"revoked","reactivation must not restore parent access without fresh authorization");
});
