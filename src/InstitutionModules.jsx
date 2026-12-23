import { useEffect, useState } from "react";
import api from "./api.js";
import SecureIcon from "./SecureIcon.jsx";
import InstitutionStudents from "./institution-modules/InstitutionStudents.jsx";
import InstitutionStaff from "./institution-modules/InstitutionStaff.jsx";
import InstitutionFinance from "./institution-modules/InstitutionFinance.jsx";
import InstitutionAcademics from "./institution-modules/InstitutionAcademics.jsx";
import InstitutionQueue from "./institution-modules/InstitutionQueue.jsx";
import InstitutionLibrary from "./institution-modules/InstitutionLibrary.jsx";
import InstitutionExaminations from "./institution-modules/InstitutionExaminations.jsx";
import InstitutionGrievances from "./institution-modules/InstitutionGrievances.jsx";
import InstitutionCertificates from "./institution-modules/InstitutionCertificates.jsx";
import InstitutionReports from "./institution-modules/InstitutionReports.jsx";
import InstitutionCalendar from "./institution-modules/InstitutionCalendar.jsx";
import InstitutionSchoolPosts from "./institution-modules/InstitutionSchoolPosts.jsx";
import InstitutionAdmissions from "./institution-modules/InstitutionAdmissions.jsx";

const moduleCards = [
  { key:"Students", title:"Student Management", description:"Student profiles, guardian contacts, status history and enrollment.", icon:"graduation" },
  { key:"Admissions", title:"Admission Review", description:"Review student applications, request corrections and approve or reject admissions.", icon:"file-check" }, 
  { key:"Staff", title:"Staff Management", description:"Employee directory, departments, designations and staff status.", icon:"users" },
  { key:"Academics", title:"Academics", description:"Classes, subjects, sections, attendance, timetable and results.", icon:"book" },
  { key:"Homework", title:"Homework & Assignments", description:"Class-wise homework, subject instructions and due dates.", icon:"book-open" },
  { key:"Notices", title:"Notices & Circulars", description:"School announcements for students, teachers and staff.", icon:"message-square" },
  { key:"Finance", title:"Finance & Fees", description:"Fee invoices, payment entries, outstanding balances and collection ledger.", icon:"wallet" },
  { key:"Queue", title:"Service Queue", description:"Digital tokens, department counters, service appointments and live student service flow.", icon:"clock" },
  { key:"Library", title:"Library", description:"Catalogue, book circulation, overdue returns and reservations.", icon:"book-open" },
  { key:"Calendar", title:"Academic Calendar", description:"Academic dates, holidays, admissions, deadlines and campus events.", icon:"calendar-days" },
  { key:"Examinations", title:"Examinations", description:"Exam schedules, registration, roll numbers, marks and results.", icon:"graduation-cap" },
  { key:"Grievances", title:"Grievances & Helpdesk", description:"Student tickets, service deadlines, staff replies and resolution.", icon:"message-square" },
  { key:"Certificates", title:"Certificates", description:"Bonafide, character, transfer and fee-clearance certificate workflow.", icon:"file-check" },
  { key:"Reports", title:"Reports & Exports", description:"Download student, attendance, finance, library and examination reports.", icon:"file-spreadsheet" },
];
const money = paise => "₹" + (Number(paise || 0) / 100).toLocaleString("en-IN",{minimumFractionDigits:2,maximumFractionDigits:2});
function DashboardBarChart({title,subtitle,items,emptyLabel="No records available yet"}) {
  const max=Math.max(1,...items.map(item=>item.value));
  return <section className="institutionAnalyticsCard"><div className="institutionAnalyticsHeading"><div><h3>{title}</h3><p>{subtitle}</p></div><span>Live data</span></div>
    {items.length===0?<p className="institutionAnalyticsEmpty">{emptyLabel}</p>:<div className="institutionBarChart" role="img" aria-label={title+": "+items.map(x=>x.label+" "+x.value).join(", ")}>
      {items.map(item=><div className="institutionBarRow" key={item.label}><div className="institutionBarLabel"><span>{item.label}</span><strong>{item.value.toLocaleString("en-IN")}</strong></div><div className="institutionBarTrack"><span style={{width:(item.value/max*100)+"%"}}/></div></div>)}
    </div>}
  </section>;
}
const moduleGroups = [
  { title:"People & admissions", description:"Manage your school community and student lifecycle.", keys:["Students","Admissions","Staff"] },
  { title:"Teaching & learning", description:"Organise classes, learning activities and academic schedules.", keys:["Academics","Homework","Notices","Examinations","Calendar","Library"] },
  { title:"Finance & school operations", description:"Handle collections, services, student support and records.", keys:["Finance","Queue","Grievances","Certificates","Reports"] }
];

export default function InstitutionModules({ institutionId, institutionType="college" }) {
  const isSchool=institutionType==="school";
  const [tab,setTab]=useState("Overview");
  const [students,setStudents]=useState([]);
  const [admissionApplications,setAdmissionApplications]=useState([]);
  const [canReviewAdmissions,setCanReviewAdmissions]=useState(false);
  const [canManageStudents,setCanManageStudents]=useState(false);
  const [staff,setStaff]=useState([]);
  const [invoices,setInvoices]=useState([]);
  const [refundPayments,setRefundPayments]=useState([]);
  const [refundRequests,setRefundRequests]=useState([]);
  const [canRequestRefund,setCanRequestRefund]=useState(false);
  const [canReviewRefunds,setCanReviewRefunds]=useState(false);
  const [courses,setCourses]=useState([]);
  const [enrollments,setEnrollments]=useState([]);
  const [sections,setSections]=useState([]);
  const [sectionForm,setSectionForm]=useState({courseId:"",sectionCode:"",sectionName:"",capacity:""});
  const [enrollmentForm,setEnrollmentForm]=useState({courseId:"",studentUserId:"",sectionId:""});
  const [assessments,setAssessments]=useState([]);
  const [timetable,setTimetable]=useState([]);
  const [timetableForm,setTimetableForm]=useState({courseId:"",weekday:"1",startsAt:"09:00",endsAt:"10:00",room:"",staffId:""});
  const [profileDrafts,setProfileDrafts]=useState({});
  const [overview,setOverview]=useState(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [staffForm,setStaffForm]=useState({fullName:"",email:"",employeeCode:"",department:"",designation:""});
  const [invoiceForm,setInvoiceForm]=useState({studentUserId:"",feeHead:"Tuition fee",description:"",amount:"",dueDate:""});
  const [courseForm,setCourseForm]=useState({courseCode:"",title:"",department:"",academicYear:"2026-2027"});
  const [attendanceForm,setAttendanceForm]=useState({courseId:"",studentUserId:"",date:new Date().toISOString().slice(0,10),status:"present"});
  const [paymentForm,setPaymentForm]=useState({invoiceId:"",amount:"",method:"upi",reference:""});
  const [assessmentForm,setAssessmentForm]=useState({courseId:"",title:"",examDate:new Date().toISOString().slice(0,10),totalMarks:"100"});
  const [resultForm,setResultForm]=useState({assessmentId:"",studentUserId:"",marksObtained:""});

  async function load() {
    if(!institutionId)return;
    setBusy(true);setError("");
    try {
      const [s,st,f,c,e,o,t,sec,refundData,admissionData]=await Promise.all([
        api(`/api/institutions/${encodeURIComponent(institutionId)}/students`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/staff`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/finance`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/courses`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/enrollments`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/operations/overview`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/timetable`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/sections`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/refunds`,{cache:"no-store"}).catch(()=>({payments:[],refunds:[],canRequest:false,canReview:false})),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/admission-requests`,{cache:"no-store"}).catch(()=>({applications:[]}))
      ]);
      setStudents(s.students||[]);setCanManageStudents(!!s.canManage);setAdmissionApplications(admissionData.applications||[]);setCanReviewAdmissions(admissionData.success!==false&&Array.isArray(admissionData.applications));setProfileDrafts(Object.fromEntries((s.students||[]).map(item=>[item.userId,{studentNumber:item.studentNumber||"",department:item.department||"",program:item.program||"",academicYear:item.academicYear||"",status:item.status||"active",statusReason:""}])));setStaff(st.staff||[]);setInvoices(f.invoices||[]);setRefundPayments(refundData.payments||[]);setRefundRequests(refundData.refunds||[]);setCanRequestRefund(!!refundData.canRequest);setCanReviewRefunds(!!refundData.canReview);setCourses(c.courses||[]);setEnrollments(e.enrollments||[]);setSections(sec.sections||[]);setOverview(o.overview||null);setTimetable(t.entries||[]);
      const firstCourse=(c.courses||[])[0];
      if(firstCourse){setAssessmentForm(v=>({...v,courseId:v.courseId||firstCourse.id}));const a=await api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(firstCourse.id)}/assessments`,{cache:"no-store"});setAssessments(a.assessments||[]);}else setAssessments([]);
    } catch(err){setError(err.message||"Institution modules could not be loaded.");}
    finally{setBusy(false);}
  }
  useEffect(()=>{load();},[institutionId]);

  async function run(action,success) {
    setBusy(true);setError("");setMessage("");
    try{await action();setMessage(success);await load();}
    catch(err){setError(err.message||"The operation could not be saved.");}
    finally{setBusy(false);}
  }
  async function saveStaff(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/staff`,{method:"POST",body:JSON.stringify(staffForm)}),"Staff record saved.");setStaffForm({fullName:"",email:"",employeeCode:"",department:"",designation:""});}
  async function saveInvoice(e){e.preventDefault();const student=students.find(s=>s.userId===invoiceForm.studentUserId);if(!student){setError("Choose a student from the directory.");return;}await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/invoices`,{method:"POST",body:JSON.stringify({studentUserId:student.userId,feeHead:invoiceForm.feeHead,description:invoiceForm.description,amountPaise:Math.round(Number(invoiceForm.amount)*100),dueDate:invoiceForm.dueDate})}),"Fee invoice created.");setInvoiceForm(v=>({...v,amount:"",description:"",dueDate:""}));}
  async function saveCourse(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/courses`,{method:"POST",body:JSON.stringify(courseForm)}),"Course created.");setCourseForm(v=>({...v,courseCode:"",title:"",department:""}));}
  async function markAttendance(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(attendanceForm.courseId)}/attendance`,{method:"POST",body:JSON.stringify(attendanceForm)}),"Attendance saved.");}
  async function saveTimetableEntry(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/timetable`,{method:"POST",body:JSON.stringify({...timetableForm,weekday:Number(timetableForm.weekday)})}),"Timetable entry saved.");}
  async function saveSection(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/sections`,{method:"POST",body:JSON.stringify({...sectionForm,capacity:sectionForm.capacity||null})}),"Course section created.");setSectionForm(v=>({...v,sectionCode:"",sectionName:"",capacity:""}));}
  async function saveEnrollment(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/enrollments`,{method:"POST",body:JSON.stringify({...enrollmentForm,sectionId:enrollmentForm.sectionId||null})}),"Student enrolled in course section.");setEnrollmentForm(v=>({...v,studentUserId:"",sectionId:""}));}
  async function withdrawEnrollment(enrollmentId){if(!window.confirm("Withdraw this student from the course?"))return;await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/enrollments/${encodeURIComponent(enrollmentId)}`,{method:"DELETE"}),"Course enrollment withdrawn.");}
  async function deleteTimetableEntry(entryId){if(!window.confirm("Delete this timetable entry?"))return;await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/timetable/${encodeURIComponent(entryId)}`,{method:"DELETE"}),"Timetable entry deleted.");}
  async function receivePayment(e){e.preventDefault();const key=crypto.randomUUID();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/invoices/${encodeURIComponent(paymentForm.invoiceId)}/payments`,{method:"POST",headers:{"Idempotency-Key":key},body:JSON.stringify({amountPaise:Math.round(Number(paymentForm.amount)*100),method:paymentForm.method,reference:paymentForm.reference,idempotencyKey:key})}),"Payment recorded.");setPaymentForm({invoiceId:"",amount:"",method:"upi",reference:""});}
  async function requestRefund(paymentId,studentUserId,amountPaise,reason){
    const key=crypto.randomUUID();
    await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/payments/${encodeURIComponent(paymentId)}/refunds`,{method:"POST",headers:{"Idempotency-Key":key},body:JSON.stringify({studentUserId,amountPaise,reason})}),"Refund request submitted for independent institution review.");
  }
  async function reviewRefund(refund,decision){
    const reviewNote=window.prompt("Add the institution review note:");
    if(reviewNote===null||reviewNote.trim().length<4)return;
    const externalReference=decision==="record"?window.prompt("Enter the external bank/UPI reference for the refund already transferred:"):"";
    if(decision==="record"&&(!externalReference||externalReference.trim().length<4))return;
    await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/refunds/${encodeURIComponent(refund.id)}`,{method:"PATCH",body:JSON.stringify({decision,reviewNote,externalReference})}),decision==="record"?"External refund recorded in the fee ledger.":`Refund request ${decision}d.`);
  }
  async function createOnlinePaymentLink(invoiceId){setBusy(true);setError("");setMessage("");try{const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/invoices/${encodeURIComponent(invoiceId)}/payment-link`,{method:"POST",body:JSON.stringify({})});setMessage("Secure payment link created. Payment will be recorded only after verified provider confirmation.");await load();return result.paymentLink||null;}catch(err){setError(err.message||"Online payment link could not be created.");return null;}finally{setBusy(false);}}
  async function reviewAdmission(requestId,status,reviewNote){await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/admission-requests/${encodeURIComponent(requestId)}`,{method:"PATCH",body:JSON.stringify({status,reviewNote})}),status==="approved"?"Admission approved; student membership created.":status==="rejected"?"Admission rejected.":"Correction requested from student.");}
  async function saveStudentProfile(userId){const draft=profileDrafts[userId]||{};await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(userId)}`,{method:"PUT",body:JSON.stringify(draft)}),"Student profile updated.");}
  async function promoteStudent(userId,nextProgram){const draft=profileDrafts[userId]||{};const graduating=nextProgram==="__graduate__";await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/students/${encodeURIComponent(userId)}`,{method:"PUT",body:JSON.stringify({...draft,program:graduating?"Class 12":nextProgram,...(graduating?{status:"graduated",statusReason:"Completed Class 12"}:{})})}),graduating?"Student graduated after Class 12.":"Student promoted to "+nextProgram+".");}
  async function loadAssessments(courseId){setAssessmentForm(v=>({...v,courseId}));setResultForm(v=>({...v,assessmentId:"",studentUserId:""}));if(!courseId){setAssessments([]);return;}try{const a=await api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(courseId)}/assessments`,{cache:"no-store"});setAssessments(a.assessments||[]);}catch(err){setError(err.message||"Assessments could not be loaded.");}}
  async function saveAssessment(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(assessmentForm.courseId)}/assessments`,{method:"POST",body:JSON.stringify(assessmentForm)}),"Assessment created.");setAssessmentForm(v=>({...v,title:"",totalMarks:"100"}));}
  async function saveResult(e){e.preventDefault();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/assessments/${encodeURIComponent(resultForm.assessmentId)}/results/${encodeURIComponent(resultForm.studentUserId)}`,{method:"PUT",body:JSON.stringify({marksObtained:Number(resultForm.marksObtained)})}),"Student result saved.");}

  if(!institutionId)return <section className="panel"><h3>Institution modules</h3><p>Select an active institution administrator membership to manage its modules.</p></section>;
  const navGroups = [
    { title:"ACADEMIC", items:[["Academics","Academics"],["Homework","Homework & Assignments"],["Notices","Notices & Circulars"],["Examinations","Examinations"],["Calendar","Academic Calendar"],["Library","Library"],["Reports","Reports & Exports"]] },
    { title:"ADMINISTRATION", items:[["Students","Student Management"],["Admissions","Admission Review"],["Staff","Staff Management"],["Finance","Finance & Fees"],["Queue","Service Queue"],["Grievances","Grievances & Helpdesk"],["Certificates","Certificates"]] }
  ];
  return <section className="panel institutionModules institutionDashboardShell">
    <div className="eyebrow dark">SECUREID · {isSchool?"SCHOOL":"COLLEGE"} MANAGEMENT</div>
    <h2>{tab==="Overview"?(isSchool?"School Dashboard":"College Dashboard"):moduleCards.find(item=>item.key===tab)?.title||"Institution module"}</h2>
    <div className="institutionWorkspaceLayout">
      <aside className="institutionSidebar" aria-label="School management navigation">
        <button type="button" className={tab==="Overview"?"active":""} onClick={()=>setTab("Overview")}><span>▦</span> Dashboard</button>
        {navGroups.map(group=><div className="institutionNavGroup" key={group.title}><small>{group.title}</small>{group.items.map(([key,label])=><button type="button" key={key} className={tab===key?"active":""} onClick={()=>{setMessage("");setError("");setTab(key);}}><span>{key==="Academics"?"▤":key==="Examinations"?"✎":key==="Calendar"?"▦":key==="Library"?"▣":key==="Reports"?"▥":key==="Students"?"♙":key==="Staff"?"♧":key==="HR"?"◷":key==="Finance"?"₹":key==="Queue"?"◉":key==="Grievances"?"☏":"▧"}</span>{label}</button>)}</div>)}
      </aside>
      <main className="institutionWorkspaceMain">
    {tab==="Overview"&&<>
      <p className="lead">Each department has its own workspace. The figures below are shared institution-wide summaries; open a module to manage its records separately.</p>
      {overview&&<div className="collegeValueGrid institutionAdminOverview">
        <article className="panel"><h3>Total students</h3><p>{overview.students}</p><small>Active institution records</small></article>
        <article className="panel"><h3>Staff members</h3><p>{overview.staff}</p><small>School workforce</small></article>
        <article className="panel"><h3>Courses / classes</h3><p>{overview.courses}</p><small>Academic catalogue</small></article>
        <article className="panel"><h3>Fees collected</h3><p>{money(overview.collectedPaise)}</p><small>Recorded payments</small></article>
      </div>}
      <section className="institutionDashboardInsights">
        <div className="institutionInsightsIntro"><div><span className="institutionDashboardEyebrow">INSTITUTION ANALYTICS</span><h3>School performance at a glance</h3><p>Charts update from records currently available to this school account.</p></div><span className="institutionLiveIndicator"><i/> Live school records</span></div>
        <div className="institutionAnalyticsGrid">
          <DashboardBarChart title="Students by class / programme" subtitle="Current student directory distribution" items={Object.entries(students.reduce((acc,s)=>{const label=(s.program||s.department||"Unassigned").trim()||"Unassigned";acc[label]=(acc[label]||0)+1;return acc;},{})).sort((a,b)=>b[1]-a[1]).slice(0,7).map(([label,value])=>({label,value}))}/>
          <DashboardBarChart title="Fee invoice status" subtitle="Invoice amounts grouped by current status" items={Object.entries(invoices.reduce((acc,i)=>{const label=(i.status||"unknown").replace(/_/g," ");acc[label]=(acc[label]||0)+Number(i.amountPaise||0)/100;return acc;},{})).map(([label,value])=>({label,value:Math.round(value)})).sort((a,b)=>b.value-a.value)} emptyLabel="No fee invoices recorded yet."/>
        </div>
        <div className="institutionDashboardQuickStats">
          <article><span>Admission requests</span><strong>{admissionApplications.length}</strong><small>{admissionApplications.filter(a=>a.status==="pending"||a.status==="submitted").length} awaiting review</small></article>
          <article><span>Course enrolments</span><strong>{enrollments.length}</strong><small>Current course assignments</small></article>
          <article><span>Outstanding invoice balance</span><strong>{money(invoices.reduce((sum,i)=>sum+Math.max(0,Number(i.amountPaise||0)-Number(i.paidPaise||0)),0))}</strong><small>Based on fee ledger records</small></article>
        </div>
      </section>
      <section className="institutionDashboardWelcome" aria-label="School dashboard introduction">
        <div className="institutionDashboardWelcomeCopy">
          <span className="institutionDashboardEyebrow">SCHOOL OVERVIEW</span>
          <strong>Your school, all in one place</strong>
          <p>Monitor key figures, open the right workspace and manage daily school operations from one organised dashboard.</p>
        </div>
        <div className="institutionDashboardWelcomeMark" aria-hidden="true"><span>🏫</span><small>SecureID School Workspace</small></div>
      </section>
      <div className="institutionModuleGroups" aria-label="School management modules">
        {moduleGroups.map(group=><section className="institutionModuleGroup" key={group.title}>
          <div className="institutionModuleGroupHeading"><div><h3>{group.title}</h3><p>{group.description}</p></div><span>{group.keys.length} workspaces</span></div>
          <div className="institutionModuleLauncherGrid">
            {group.keys.map(key=>moduleCards.find(item=>item.key===key)).filter(Boolean).map(item=><button type="button" className="institutionModuleLauncher" key={item.key} onClick={()=>{setMessage("");setError("");setTab(item.key);}}>
              <span className="institutionModuleLauncherIcon"><SecureIcon name={item.icon} size={23} /></span>
              <span className="institutionModuleLauncherCopy"><strong>{item.title}</strong><small>{item.description}</small></span>
              <span className="institutionModuleLauncherAction">Open <span aria-hidden="true">→</span></span>
            </button>)}
          </div>
        </section>)}
      </div>
      <p className="collegePrivacyNote">Staff account linking requires an exact matching email and active institution membership; linking does not grant additional permissions. Online fee links require configured Razorpay credentials and are settled only by signed webhooks. All writes remain institution-scoped and audited.</p>
    </>}
    {tab!=="Overview"&&<div className="institutionModuleHeader">
      <button type="button" className="secondary" onClick={()=>{setMessage("");setError("");setTab("Overview");}}>← All institution modules</button>
      <span>Separate workspace · Institution-scoped access</span>
    </div>}
    {busy&&<p>Loading / saving securely…</p>}
    {tab==="Admissions"&&<InstitutionAdmissions applications={admissionApplications} canReview={canReviewAdmissions} reviewAdmission={reviewAdmission} busy={busy}/>}
    {tab==="Students"&&<InstitutionStudents institutionId={institutionId} institutionType={institutionType} canManageStudents={canManageStudents} students={students} profileDrafts={profileDrafts} setProfileDrafts={setProfileDrafts} saveStudentProfile={saveStudentProfile} promoteStudent={promoteStudent} busy={busy} refreshStudents={load}/>}
    {tab==="Staff"&&<InstitutionStaff institutionId={institutionId} staff={staff} staffForm={staffForm} setStaffForm={setStaffForm} saveStaff={saveStaff} busy={busy} run={run}/>}
    {tab==="Finance"&&<InstitutionFinance students={students} invoiceForm={invoiceForm} setInvoiceForm={setInvoiceForm} saveInvoice={saveInvoice} invoices={invoices} money={money} paymentForm={paymentForm} setPaymentForm={setPaymentForm} receivePayment={receivePayment} createOnlinePaymentLink={createOnlinePaymentLink} refundPayments={refundPayments} refundRequests={refundRequests} canRequestRefund={canRequestRefund} canReviewRefunds={canReviewRefunds} requestRefund={requestRefund} reviewRefund={reviewRefund} busy={busy}/>}
    {tab==="Academics"&&<InstitutionAcademics institutionType={institutionType} sections={sections} sectionForm={sectionForm} setSectionForm={setSectionForm} saveSection={saveSection} enrollments={enrollments} enrollmentForm={enrollmentForm} setEnrollmentForm={setEnrollmentForm} saveEnrollment={saveEnrollment} withdrawEnrollment={withdrawEnrollment} courses={courses} courseForm={courseForm} setCourseForm={setCourseForm} saveCourse={saveCourse} attendanceForm={attendanceForm} setAttendanceForm={setAttendanceForm} markAttendance={markAttendance} students={students} staff={staff} timetable={timetable} timetableForm={timetableForm} setTimetableForm={setTimetableForm} saveTimetableEntry={saveTimetableEntry} deleteTimetableEntry={deleteTimetableEntry} assessmentForm={assessmentForm} setAssessmentForm={setAssessmentForm} loadAssessments={loadAssessments} saveAssessment={saveAssessment} assessments={assessments} resultForm={resultForm} setResultForm={setResultForm} saveResult={saveResult} busy={busy}/>}
    {tab==="Queue"&&<InstitutionQueue institutionId={institutionId}/>}
    {tab==="Library"&&<InstitutionLibrary institutionId={institutionId} students={students}/>}
    {tab==="Calendar"&&<InstitutionCalendar institutionId={institutionId}/>}
    {tab==="Examinations"&&<InstitutionExaminations institutionId={institutionId} students={students}/>}
    {tab==="Grievances"&&<InstitutionGrievances institutionId={institutionId}/>}
    {tab==="Certificates"&&<InstitutionCertificates institutionId={institutionId}/>}
    {tab==="Reports"&&<InstitutionReports institutionId={institutionId}/>}
    {tab==="Homework"&&<InstitutionSchoolPosts institutionId={institutionId} type="homework"/>}
    {tab==="Notices"&&<InstitutionSchoolPosts institutionId={institutionId} type="notice"/>}
    {error&&<p className="collegeAlert error" role="alert">{error}</p>}{message&&<p className="collegeAlert" role="status">{message}</p>}
      </main>
    </div>
  </section>;
}
