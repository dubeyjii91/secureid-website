import { useEffect, useState } from "react";
import api from "../api.js";
const SCHOOL_GRADES=["Nursery","LKG","UKG",...Array.from({length:12},(_,i)=>"Class "+(i+1))];
function nextSchoolGrade(program){const i=SCHOOL_GRADES.findIndex(x=>x.toLowerCase()===String(program||"").trim().toLowerCase());return i>=0?SCHOOL_GRADES[i+1]||null:null;}

const emptyGuardian={fullName:"",relationship:"parent",email:"",phone:"",isPrimary:false};

export default function InstitutionStudents({institutionId,institutionType="college",canManageStudents,students,profileDrafts,setProfileDrafts,saveStudentProfile,promoteStudent,busy,refreshStudents,pagination,loadMoreStudents}){
 const isSchool=institutionType==="school";
 const [selectedStudentId,setSelectedStudentId]=useState("");
 const [guardians,setGuardians]=useState([]);
 const [canManageGuardians,setCanManageGuardians]=useState(false);
 const [history,setHistory]=useState([]);
 const [offboarding,setOffboarding]=useState(null);
 const [guardianDraft,setGuardianDraft]=useState(emptyGuardian);
 const [editingGuardianId,setEditingGuardianId]=useState("");
 const [loadingDetails,setLoadingDetails]=useState(false);
 const [savingGuardian,setSavingGuardian]=useState(false);
 const [error,setError]=useState("");
 const [notice,setNotice]=useState("");
 const [enrollmentEmails,setEnrollmentEmails]=useState("");
 const [enrollmentProgram,setEnrollmentProgram]=useState("");
 const [enrollmentDepartment,setEnrollmentDepartment]=useState("");
 const [enrollmentYear,setEnrollmentYear]=useState(new Date().getFullYear()+"-"+(new Date().getFullYear()+1));
 const [enrolling,setEnrolling]=useState(false);
 const [enrollmentProgress,setEnrollmentProgress]=useState("");
 const [csvFileName,setCsvFileName]=useState("");
 const [academicCourses,setAcademicCourses]=useState([]);
 const [selectedCourseId,setSelectedCourseId]=useState("");
 const [inviteEmails,setInviteEmails]=useState("");
 const [inviteLinks,setInviteLinks]=useState([]);
 const [inviting,setInviting]=useState(false);
 const [inviteHistory,setInviteHistory]=useState([]);
 const [promotionSelection,setPromotionSelection]=useState([]);
 const [promotionTargetProgram,setPromotionTargetProgram]=useState("");
 const [promotionTargetYear,setPromotionTargetYear]=useState("");
 const [promoting,setPromoting]=useState(false);

 useEffect(()=>{let active=true;api(`/api/institutions/${encodeURIComponent(institutionId)}/courses`,{cache:"no-store"}).then(result=>{if(active)setAcademicCourses(result.courses||[]);}).catch(()=>{if(active)setAcademicCourses([]);});if(canManageStudents)api(`/api/institutions/${encodeURIComponent(institutionId)}/student-invitations`,{cache:"no-store"}).then(result=>{if(active)setInviteHistory(result.invitations||[]);}).catch(()=>{});return()=>{active=false;};},[institutionId,canManageStudents]);


 async function loadDetails(userId){
  setSelectedStudentId(userId);setLoadingDetails(true);setError("");setNotice("");setOffboarding(null);
  try{
   const [g,h,o]=await Promise.all([
    api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(userId)}/guardians`,{cache:"no-store"}),
    api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(userId)}/status-history`,{cache:"no-store"}),
    api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(userId)}/offboarding`,{cache:"no-store"})
   ]);
   setGuardians(g.guardians||[]);setCanManageGuardians(!!g.canManage);setHistory(h.history||[]);setOffboarding(o);
  }catch(err){setError(err.message||"Student lifecycle records could not be loaded.");}
  finally{setLoadingDetails(false);}
 }
 function editGuardian(item){
  setEditingGuardianId(item.id);
  setGuardianDraft({fullName:item.fullName,relationship:item.relationship,email:item.email||"",phone:item.phone||"",isPrimary:!!item.isPrimary});
 }
 async function saveGuardian(event){
  event.preventDefault();if(!selectedStudentId)return;
  setSavingGuardian(true);setError("");setNotice("");
  try{
   const path=`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(selectedStudentId)}/guardians`;
   await api(editingGuardianId?`${path}/${encodeURIComponent(editingGuardianId)}`:path,{method:editingGuardianId?"PATCH":"POST",body:JSON.stringify(guardianDraft)});
   setGuardianDraft(emptyGuardian);setEditingGuardianId("");setNotice(editingGuardianId?"Guardian contact updated.":"Guardian contact added.");
   await loadDetails(selectedStudentId);
  }catch(err){setError(err.message||"Guardian contact could not be saved.");}
  finally{setSavingGuardian(false);}
 }
 async function deleteGuardian(item){
  if(!window.confirm(`Delete guardian contact for ${item.fullName}?`))return;
  setSavingGuardian(true);setError("");setNotice("");
  try{
   await api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(selectedStudentId)}/guardians/${encodeURIComponent(item.id)}`,{method:"DELETE"});
   setNotice("Guardian contact deleted.");await loadDetails(selectedStudentId);
  }catch(err){setError(err.message||"Guardian contact could not be deleted.");}
  finally{setSavingGuardian(false);}
 }
 return <>
  <h3>Student directory</h3>
  <p className="collegePrivacyNote">Only active or institution-suspended student memberships are listed. Graduating or withdrawing a student blocks institution access, withdraws active course enrolments, revokes parent-portal links and retains historical records. No automatic deletion occurs.</p>
  {canManageStudents&&<section className="collegeSubmissionForm" aria-label="Invite new student accounts">
   <h4>Invite new students · create SecureID account separately</h4>
   <p className="collegePrivacyNote">Use this for students who do not yet have a SecureID account. Each email receives a unique, one-time link valid for 7 days. Share links through your approved channel; SecureID does not send email automatically. Students must create/sign in to SecureID, verify the invited email, then accept.</p>
   <label>New student email addresses<textarea rows="4" value={inviteEmails} onChange={event=>setInviteEmails(event.target.value)} placeholder={"newstudent1@example.com\nnewstudent2@example.com"} disabled={inviting}/></label>
   <button type="button" className="primary" disabled={inviting||!inviteEmails.trim()} onClick={async()=>{
    const emails=[...new Set(inviteEmails.split(/[\n,;]+/).map(value=>value.trim().toLowerCase()).filter(Boolean))];
    if(!emails.length||emails.length>5000){setError("Enter between 1 and 5,000 unique student email addresses.");return;}
    setInviting(true);setError("");setNotice("");setInviteLinks([]);
    try{
     const result=await api("/api/institutions/"+encodeURIComponent(institutionId)+"/student-invitations/bulk",{method:"POST",body:JSON.stringify({emails,program:enrollmentProgram,department:enrollmentDepartment,academicYear:enrollmentYear,...(selectedCourseId?{courseId:selectedCourseId}:{})})});
     setInviteLinks(result.created||[]);setInviteEmails((result.alreadyMembers||[]).join("\\n"));
     setNotice((result.createdCount||0)+" invitation(s) created; "+(result.alreadyMemberCount||0)+" email(s) already had institution membership.");
     const history=await api("/api/institutions/"+encodeURIComponent(institutionId)+"/student-invitations",{cache:"no-store"});setInviteHistory(history.invitations||[]);
    }catch(err){setError(err.message||"Student invitations could not be created.");}
    finally{setInviting(false);}
   }}>{inviting?"Creating invitations…":"Create secure student invitations"}</button>
   {inviteLinks.length>0&&<div className="collegeRequestList"><strong>Share these one-time links</strong>{inviteLinks.map(item=><article className="collegeRequest" key={item.id}><strong>{item.email}</strong><input readOnly value={window.location.origin+item.acceptancePath} onFocus={event=>event.target.select()}/><button type="button" className="secondary" onClick={()=>navigator.clipboard?.writeText(window.location.origin+item.acceptancePath)}>Copy invitation link</button><small>Expires {new Date(item.expiresAt).toLocaleString()}</small></article>)}</div>}
   {inviteHistory.length>0&&<div className="collegeRequestList"><h4>Recent student invitations</h4>{inviteHistory.slice(0,30).map(item=><article className="collegeRequest" key={item.id}><strong>{item.email}</strong><small>{item.acceptedAt?"Accepted":item.revokedAt?"Revoked":new Date(item.expiresAt)<new Date()?"Expired":"Pending"} · {item.program} · {item.academicYear}</small>{!item.acceptedAt&&!item.revokedAt&&<button type="button" className="secondary" onClick={async()=>{try{await api("/api/institutions/"+encodeURIComponent(institutionId)+"/student-invitations/"+encodeURIComponent(item.id),{method:"DELETE"});setInviteHistory(current=>current.map(row=>row.id===item.id?{...row,revokedAt:new Date().toISOString()}:row));}catch(err){setError(err.message||"Invitation could not be revoked.");}}}>Revoke invitation</button>}</article>)}</div>}
  </section>}
  {canManageStudents&&<form className="collegeSubmissionForm" onSubmit={async event=>{
   event.preventDefault();setError("");setNotice("");setEnrollmentProgress("");
   const emails=[...new Set(enrollmentEmails.split(/[\n,;]+/).map(value=>value.trim().toLowerCase()).filter(Boolean))];
   if(!emails.length){setError("Upload a CSV or enter at least one existing SecureID account email.");return;}
   if(emails.length>10000){setError("A single import can contain up to 10,000 students. Split larger files into separate imports.");return;}
   const invalid=emails.filter(email=>!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
   if(invalid.length){setError(invalid.length+" invalid email address(es) found. Correct them before enrolling.");return;}
   setEnrolling(true);
   const batches=Array.from({length:Math.ceil(emails.length/100)},(_,index)=>emails.slice(index*100,(index+1)*100));
   let enrolledCount=0;const failedEmails=[];const batchErrors=[];
   try{
    for(let index=0;index<batches.length;index++){
     const batch=batches[index];
     setEnrollmentProgress("Processing batch "+(index+1)+" of "+batches.length+" · "+enrolledCount+" enrolled");
     try{
      const result=await api("/api/institutions/"+encodeURIComponent(institutionId)+"/students/enroll",{method:"POST",body:JSON.stringify({emails:batch,program:enrollmentProgram,department:enrollmentDepartment,academicYear:enrollmentYear,...(selectedCourseId?{courseId:selectedCourseId}:{})})});
      enrolledCount+=Number(result.enrolledCount||0);
     }catch(err){failedEmails.push(...batch);batchErrors.push("Batch "+(index+1)+": "+(err.message||"Enrollment failed."));}
    }
    setEnrollmentEmails(failedEmails.join("\n"));
    if(failedEmails.length){
     setError(enrolledCount+" student(s) enrolled. "+failedEmails.length+" row(s) need attention; failed rows remain in the email box so you can correct and retry. "+batchErrors.slice(0,3).join(" "));
    }else{
     setNotice(enrolledCount+" existing SecureID student account(s) enrolled successfully across "+batches.length+" batch(es).");
    }
    setEnrollmentProgress("");
    await refreshStudents?.();
   }catch(err){setError(err.message||"Student enrollment could not be completed.");}
   finally{setEnrolling(false);setEnrollmentProgress("");}
  }}>
   <h4>Bulk student enrollment · CSV / batch import</h4>
   <p className="collegePrivacyNote">Upload a CSV containing an email or email-address column, or paste emails below. Imports are processed in batches of 100 with separate success/failure reporting. Only existing SecureID accounts are enrolled; this does not create accounts or send invitations. Maximum 10,000 rows per import.</p>
   <label>Upload student CSV<input type="file" accept=".csv,text/csv" disabled={enrolling} onChange={async event=>{
    const file=event.target.files?.[0];if(!file)return;
    setError("");setNotice("");
    if(file.size>2*1024*1024){setError("CSV file is too large. Maximum size is 2 MB.");event.target.value="";return;}
    try{
     const source=await file.text();
     const rows=source.replace(/^\uFEFF/,"").split(/\r?\n/).filter(line=>line.trim()).map(line=>line.split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/).map(cell=>cell.trim().replace(/^"(.*)"$/,"$1").replace(/""/g,'"')));
     if(!rows.length)throw new Error("The CSV file is empty.");
     const header=rows[0].map(value=>value.toLowerCase().replace(/[ _-]+/g,""));
     const emailColumn=header.findIndex(value=>["email","emailaddress","studentemail"].includes(value));
     const hasHeader=emailColumn>=0;
     const column=hasHeader?emailColumn:0;
     const values=rows.slice(hasHeader?1:0).map(row=>row[column]||"").filter(Boolean);
     if(!values.length)throw new Error("No student email addresses were found. Add an email column or put emails in the first column.");
     if(values.length>10000)throw new Error("This CSV contains more than 10,000 rows. Split it into smaller files.");
     setEnrollmentEmails(values.join("\n"));setCsvFileName(file.name);
     setNotice(values.length.toLocaleString("en-IN")+" email row(s) loaded from "+file.name+". Review the list and enrollment details before submitting.");
    }catch(err){setError(err.message||"CSV could not be read.");setCsvFileName("");}
    event.target.value="";
   }}/></label>
   {csvFileName&&<p className="collegePrivacyNote">Loaded file: {csvFileName}</p>}
   <label>Student account emails<textarea required rows="5" maxLength="1000000" placeholder={"student1@example.com\nstudent2@example.com"} value={enrollmentEmails} onChange={event=>{setEnrollmentEmails(event.target.value);setCsvFileName("");}}/></label>
   <label>{isSchool?"Class / grade":"Program"}<input required list={isSchool?"schoolGrades":undefined} maxLength="120" placeholder="Class 3 or B.Tech" value={enrollmentProgram} onChange={event=>setEnrollmentProgram(event.target.value)}/></label>{isSchool&&<datalist id="schoolGrades">{SCHOOL_GRADES.map(grade=><option key={grade} value={grade}/>)}</datalist>}
   <label>Section / department<input maxLength="100" placeholder="Section A or AIML" value={enrollmentDepartment} onChange={event=>setEnrollmentDepartment(event.target.value)}/></label>
   <label>Academic year<input required pattern="20[0-9]{2}-20[0-9]{2}" placeholder="2026-2027" value={enrollmentYear} onChange={event=>setEnrollmentYear(event.target.value)}/></label>
   <label>Link to class / course (optional)<select value={selectedCourseId} onChange={event=>setSelectedCourseId(event.target.value)}><option value="">Create student record only</option>{academicCourses.filter(course=>course.academicYear===enrollmentYear).map(course=><option key={course.id} value={course.id}>{course.title} · {course.courseCode}{course.department?" · "+course.department:""}</option>)}</select></label>
   <p className="collegePrivacyNote">Selecting a class/course also enrolls every listed student in it, so they can access the correct timetable, attendance and assessments. Only courses for the selected academic year are shown. Each batch is atomic: if a batch fails validation, none of its students are enrolled.</p>
   {enrollmentProgress&&<p className="collegePrivacyNote" role="status">{enrollmentProgress}</p>}
   <button className="primary" disabled={enrolling||busy}>{enrolling?"Processing batches…":"Import & enroll student accounts"}</button>
  </form>}
  {canManageStudents&&<section className="collegeSubmissionForm" aria-label="Bulk student promotion">
   <h4>Bulk promotion · move a complete class to the next academic year</h4>
   <p className="collegePrivacyNote">Select students from the same current class/program and academic year below. SecureID validates the entire cohort and updates all selected profiles in one transaction. Maximum 500 students per batch; no student is changed if any selected record is invalid.</p>
   <label>Next class / program<input required minLength="2" maxLength="120" value={promotionTargetProgram} onChange={event=>setPromotionTargetProgram(event.target.value)} placeholder={isSchool?"Class 4":"B.Tech AIML · Year 2"} /></label>
   <label>Target academic year<input required pattern="20[0-9]{2}-20[0-9]{2}" value={promotionTargetYear} onChange={event=>setPromotionTargetYear(event.target.value)} placeholder="2027-2028"/></label>
   <p className="collegePrivacyNote">{promotionSelection.length.toLocaleString("en-IN")} student(s) selected. Select the cohort using the checkboxes in the student directory.</p>
   <button type="button" className="primary" disabled={promoting||busy||!promotionSelection.length||!promotionTargetProgram.trim()||!promotionTargetYear.trim()} onClick={async()=>{
    if(promotionSelection.length>500){setError("Select at most 500 students per promotion batch.");return;}
    const selected=students.filter(student=>promotionSelection.includes(student.userId));
    const cohort=new Set(selected.map(student=>(profileDrafts[student.userId]?.program||"")+"|"+(profileDrafts[student.userId]?.academicYear||"")));
    if(selected.length!==promotionSelection.length||selected.some(student=>student.membershipStatus!=="active"||profileDrafts[student.userId]?.status!=="active")||cohort.size!==1){setError("Select active students from one current class/program and academic year only.");return;}
    if(!window.confirm("Promote "+selected.length+" student(s) to "+promotionTargetProgram+" for "+promotionTargetYear+"? This change will be audited."))return;
    setPromoting(true);setError("");setNotice("");
    try{
     const result=await api("/api/institutions/"+encodeURIComponent(institutionId)+"/students/promote-bulk",{method:"POST",body:JSON.stringify({studentUserIds:promotionSelection,targetProgram:promotionTargetProgram.trim(),targetAcademicYear:promotionTargetYear.trim()})});
     setNotice(result.promotedCount+" student(s) promoted from "+result.fromProgram+" ("+result.fromAcademicYear+") to "+result.toProgram+" ("+result.toAcademicYear+").");
     setPromotionSelection([]);setPromotionTargetProgram("");setPromotionTargetYear("");
     await refreshStudents?.();
    }catch(err){setError(err.message||"Bulk student promotion could not be completed.");}
    finally{setPromoting(false);}
   }}>{promoting?"Promoting cohort…":"Promote selected students"}</button>
  </section>}
  {students.length===0?<p>No student memberships found.</p>:<div className="collegeRequestList">{students.map(s=><article className="collegeRequest" key={s.userId}>
   <strong>{s.email}</strong><small>Institution membership: {s.membershipStatus||"active"}</small>
   <label className="collegePrivacyNote"><input type="checkbox" checked={promotionSelection.includes(s.userId)} disabled={!canManageStudents||promoting||s.membershipStatus!=="active"||profileDrafts[s.userId]?.status!=="active"} onChange={event=>setPromotionSelection(current=>event.target.checked?[...current,s.userId]:current.filter(id=>id!==s.userId))}/> Select for bulk promotion</label>
   <div className="collegeSubmissionForm">
    <label>Student number<input disabled={!canManageStudents} value={profileDrafts[s.userId]?.studentNumber||""} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],studentNumber:e.target.value}}))}/></label>
    <label>Section / department<input disabled={!canManageStudents} value={profileDrafts[s.userId]?.department||""} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],department:e.target.value}}))}/></label>
    <label>{isSchool?"Class / grade":"Program"}<input disabled={!canManageStudents} list={isSchool?"schoolGrades":undefined} value={profileDrafts[s.userId]?.program||""} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],program:e.target.value}}))}/></label>
    <label>Academic year<input disabled={!canManageStudents} placeholder="2026-2027" value={profileDrafts[s.userId]?.academicYear||""} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],academicYear:e.target.value}}))}/></label>
    <label>Record status<select disabled={!canManageStudents} value={profileDrafts[s.userId]?.status||"active"} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],status:e.target.value}}))}><option value="active">Active</option><option value="graduated">Graduated</option><option value="suspended">Suspended — institution access blocked</option><option value="withdrawn">Withdrawn — institution access blocked</option></select></label>
    {["graduated","withdrawn"].includes(profileDrafts[s.userId]?.status||"")&&<p className="collegePrivacyNote">Offboarding will suspend this student's school access, withdraw active class/course enrolments and revoke parent-portal links. Attendance, fee, exam and review history will be retained; no records are automatically deleted.</p>}
    <label>Status-change reason<input disabled={!canManageStudents} minLength="5" maxLength="500" placeholder="Required only when changing status" value={profileDrafts[s.userId]?.statusReason||""} onChange={e=>setProfileDrafts(v=>({...v,[s.userId]:{...v[s.userId],statusReason:e.target.value}}))}/></label>
    {canManageStudents&&<button type="button" className="secondary" disabled={busy} onClick={async()=>{await saveStudentProfile(s.userId);if(selectedStudentId===s.userId)await loadDetails(s.userId);}}>Save student record</button>}
    {isSchool&&canManageStudents&&nextSchoolGrade(profileDrafts[s.userId]?.program)&&<button type="button" className="secondary" disabled={busy} onClick={()=>{const current=profileDrafts[s.userId]?.program||"";const next=nextSchoolGrade(current);if(next&&window.confirm("Promote this student from "+current+" to "+next+"?"))promoteStudent(s.userId,next);}}>Promote to next class</button>}{isSchool&&canManageStudents&&String(profileDrafts[s.userId]?.program||"").trim().toLowerCase()==="class 12"&&<button type="button" className="secondary" disabled={busy} onClick={()=>{if(window.confirm("Graduate this student after Class 12?"))promoteStudent(s.userId,"__graduate__");}}>Graduate after Class 12</button>}
    <button type="button" className="secondary" disabled={loadingDetails||savingGuardian} onClick={()=>selectedStudentId===s.userId?setSelectedStudentId(""):loadDetails(s.userId)}>{selectedStudentId===s.userId?"Close lifecycle records":"Manage guardians & status history"}</button>
   </div>
   {selectedStudentId===s.userId&&<section className="collegeRequestList">
    <h4>Guardian / parent contacts</h4>
    {loadingDetails?<p>Loading student records…</p>:guardians.length===0?<p>No guardian contacts have been added.</p>:guardians.map(item=><article className="collegeRequest" key={item.id}>
     <strong>{item.fullName} · {item.relationship}</strong>{item.isPrimary===1&&<span className="collegeStatus">Primary contact</span>}
     <small>{item.email||"No email"} · {item.phone||"No phone"}</small>
     {canManageGuardians&&<div className="institutionModuleHeader"><button type="button" className="secondary" disabled={savingGuardian} onClick={()=>editGuardian(item)}>Edit</button><button type="button" className="secondary" disabled={savingGuardian} onClick={()=>deleteGuardian(item)}>Delete</button></div>}
    </article>)}
    {canManageGuardians&&<form className="collegeSubmissionForm" onSubmit={saveGuardian}>
     <h4>{editingGuardianId?"Edit guardian contact":"Add guardian contact"}</h4>
     <label>Full name<input required minLength="2" maxLength="120" value={guardianDraft.fullName} onChange={e=>setGuardianDraft(v=>({...v,fullName:e.target.value}))}/></label>
     <label>Relationship<select value={guardianDraft.relationship} onChange={e=>setGuardianDraft(v=>({...v,relationship:e.target.value}))}><option value="parent">Parent</option><option value="guardian">Guardian</option><option value="spouse">Spouse</option><option value="sibling">Sibling</option><option value="other">Other</option></select></label>
     <label>Email<input type="email" maxLength="254" value={guardianDraft.email} onChange={e=>setGuardianDraft(v=>({...v,email:e.target.value}))}/></label>
     <label>Phone<input type="tel" maxLength="30" value={guardianDraft.phone} onChange={e=>setGuardianDraft(v=>({...v,phone:e.target.value}))}/></label>
     <label><input type="checkbox" checked={guardianDraft.isPrimary} onChange={e=>setGuardianDraft(v=>({...v,isPrimary:e.target.checked}))}/> Primary guardian contact</label>
     <div className="institutionModuleHeader"><button className="primary" disabled={savingGuardian}>{savingGuardian?"Saving…":"Save guardian"}</button><button type="button" className="secondary" disabled={savingGuardian} onClick={()=>{setGuardianDraft(emptyGuardian);setEditingGuardianId("");}}>Clear</button></div>
     <small>At least one guardian email or phone number is required. Only an institution administrator can edit these records.</small>
    </form>}
    <h4>Offboarding & record retention</h4>
    {offboarding?<article className="collegeRequest">
     <strong>{offboarding.student?.status||"active"} · {offboarding.retentionStatus||"retained"}</strong>
     <small>Institution membership: {offboarding.membershipStatus} · Automatic deletion: {offboarding.automaticDeletion?"enabled":"disabled"}</small>
     <p>{offboarding.records?.courseEnrollments||0} course enrolments · {offboarding.records?.attendance||0} attendance records · {offboarding.records?.feeInvoices||0} fee invoices · {offboarding.records?.assessmentResults||0} exam results · {offboarding.records?.reviewSubmissions||0} review submissions · {offboarding.records?.parentLinks||0} parent links</p>
     <p className="collegePrivacyNote">Historical school records remain retained after offboarding. The institution must follow its applicable record-retention policy; SecureID does not automatically purge these records.</p>
     {offboarding.history?.map(item=><small key={item.id}>Offboarded {new Date(item.createdAt).toLocaleString()} · {item.details?.status} · {item.details?.courseEnrollmentsWithdrawn||0} course enrolments withdrawn · {item.details?.parentLinksRevoked||0} parent links revoked · {item.details?.fileConsentsRevoked||0} file consents revoked</small>)}
    </article>:<p>Offboarding summary unavailable.</p>}
    <h4>Student status history</h4>
    {history.length===0?<p>No status changes recorded yet.</p>:history.map(item=><article className="collegeRequest" key={item.id}><strong>{item.fromStatus} → {item.toStatus}</strong><small>{new Date(item.changedAt).toLocaleString()} · {item.changedBy}</small><p>{item.reason}</p></article>)}
   </section>}
  </article>)}</div>}
  {pagination&&<div className="institutionModuleHeader"><small>Showing {students.length.toLocaleString("en-IN")} of {pagination.total.toLocaleString("en-IN")} students · Page {pagination.page}</small>{pagination.hasMore&&<button type="button" className="secondary" disabled={busy} onClick={loadMoreStudents}>Load more students</button>}</div>}
  {error&&<p className="collegeAlert error" role="alert">{error}</p>}
  {notice&&<p className="collegeAlert" role="status">{notice}</p>}
 </>;
}
