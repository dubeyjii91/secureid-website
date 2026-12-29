import { useEffect, useState } from "react";
import api from "./api.js";
import SecureIcon from "./SecureIcon.jsx";
import InstitutionStudents from "./institution-modules/InstitutionStudents.jsx";
import InstitutionStaff from "./institution-modules/InstitutionStaff.jsx";
import InstitutionFinance from "./institution-modules/InstitutionFinance.jsx";
import InstitutionAcademics from "./institution-modules/InstitutionAcademics.jsx";
import InstitutionBulkAttendance from "./institution-modules/InstitutionBulkAttendance.jsx";
import InstitutionQueue from "./institution-modules/InstitutionQueue.jsx";
import InstitutionTransport from "./institution-modules/InstitutionTransport.jsx";
import InstitutionLibrary from "./institution-modules/InstitutionLibrary.jsx";
import InstitutionExaminations from "./institution-modules/InstitutionExaminations.jsx";
import InstitutionGrievances from "./institution-modules/InstitutionGrievances.jsx";
import InstitutionCertificates from "./institution-modules/InstitutionCertificates.jsx";
import InstitutionReports from "./institution-modules/InstitutionReports.jsx";
import InstitutionCalendar from "./institution-modules/InstitutionCalendar.jsx";
import InstitutionSchoolPosts from "./institution-modules/InstitutionSchoolPosts.jsx";
import InstitutionAdmissions from "./institution-modules/InstitutionAdmissions.jsx";
import InstitutionOperations from "./InstitutionOperations.jsx";
import InstitutionAudit from "./institution-modules/InstitutionAudit.jsx";

const moduleCards = [
  { key:"Students", title:"Student Management", description:"Student profiles, guardian contacts, status history and enrollment.", icon:"graduation" },
  { key:"Admissions", title:"Admission Review", description:"Review student applications, request corrections and approve or reject admissions.", icon:"file-check" }, 
  { key:"Staff", title:"Staff Management", description:"Employee directory, departments, designations and staff status.", icon:"users" },
  { key:"Academics", title:"Academics", description:"Classes, subjects, sections, attendance, timetable and results.", icon:"book" },
  { key:"Homework", title:"Homework & Assignments", description:"Class-wise homework, subject instructions and due dates.", icon:"book-open" },
  { key:"Notices", title:"Notices & Circulars", description:"School announcements for students, teachers and staff.", icon:"message-square" },
  { key:"Finance", title:"Finance & Fees", description:"Fee invoices, payment entries, outstanding balances and collection ledger.", icon:"wallet" },
  { key:"Queue", title:"Service Queue", description:"Digital tokens, department counters, service appointments and live student service flow.", icon:"clock" },
  { key:"Transport", title:"Transport Management", description:"Vehicle fleet, driver details, routes, pickup stops, capacity and student allocations.", icon:"bus" },
  { key:"Library", title:"Library", description:"Catalogue, book circulation, overdue returns and reservations.", icon:"book-open" },
  { key:"Calendar", title:"Academic Calendar", description:"Academic dates, holidays, admissions, deadlines and campus events.", icon:"calendar-days" },
  { key:"Examinations", title:"Examinations", description:"Exam schedules, registration, roll numbers, marks and results.", icon:"graduation-cap" },
  { key:"Grievances", title:"Grievances & Helpdesk", description:"Student tickets, service deadlines, staff replies and resolution.", icon:"message-square" },
  { key:"Certificates", title:"Certificates", description:"Bonafide, character, transfer and fee-clearance certificate workflow.", icon:"file-check" },
  { key:"Reports", title:"Reports & Exports", description:"Download student, attendance, finance, library and examination reports.", icon:"file-spreadsheet" },
  { key:"Operations", title:"Departments, Tasks & ERP", description:"Department permissions, task approvals, bulk imports and ERP setup.", icon:"settings" },
  { key:"Audit", title:"Security & Audit History", description:"Review institution activity, sensitive changes and audit event details.", icon:"shield-check" },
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
  { title:"Finance & school operations", description:"Handle collections, services, student support and records.", keys:["Finance","Queue","Grievances","Certificates","Reports","Operations"] }
];

export default function InstitutionModules({ institutionId, institutionName="", institutionType="college" }) {
  const isSchool=institutionType==="school";
  const isUniversity=institutionType==="university";
  const institutionLabel=isSchool?"School":isUniversity?"University":"College";
  const [tab,setTab]=useState("Overview");
  const [students,setStudents]=useState([]);
  const [studentPagination,setStudentPagination]=useState(null);
  const [admissionApplications,setAdmissionApplications]=useState([]);
  const [admissionPagination,setAdmissionPagination]=useState(null);
  const [admissionFilter,setAdmissionFilter]=useState("open");
  const [canReviewAdmissions,setCanReviewAdmissions]=useState(false);
  const [canManageStudents,setCanManageStudents]=useState(false);
  const [staff,setStaff]=useState([]);
  const [invoices,setInvoices]=useState([]);
  const [refundPayments,setRefundPayments]=useState([]);
  const [refundRequests,setRefundRequests]=useState([]);
  const [feeWaivers,setFeeWaivers]=useState([]);
  const [canRequestWaivers,setCanRequestWaivers]=useState(false);
  const [canReviewWaivers,setCanReviewWaivers]=useState(false);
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
      const [s,st,f,c,e,o,t,sec,refundData,admissionData,waiverData]=await Promise.all([
        api(`/api/institutions/${encodeURIComponent(institutionId)}/students?page=1&pageSize=100`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/staff`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/finance`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/courses`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/enrollments`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/operations/overview`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/timetable`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/sections`,{cache:"no-store"}),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/refunds`,{cache:"no-store"}).catch(()=>({payments:[],refunds:[],canRequest:false,canReview:false})),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/admission-requests?page=1&pageSize=50&status=open`,{cache:"no-store"}).catch(()=>({applications:[],pagination:null})),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/waivers`,{cache:"no-store"}).catch(()=>({waivers:[],canRequest:false,canReview:false}))
      ]);
      setStudents(s.students||[]);setStudentPagination(s.pagination||null);setCanManageStudents(!!s.canManage);setAdmissionApplications(admissionData.applications||[]);setAdmissionPagination(admissionData.pagination||null);setAdmissionFilter("open");setCanReviewAdmissions(admissionData.success!==false&&Array.isArray(admissionData.applications));setProfileDrafts(Object.fromEntries((s.students||[]).map(item=>[item.userId,{studentNumber:item.studentNumber||"",department:item.department||"",program:item.program||"",academicYear:item.academicYear||"",status:item.status||"active",statusReason:""}])));setStaff(st.staff||[]);setInvoices(f.invoices||[]);setRefundPayments(refundData.payments||[]);setRefundRequests(refundData.refunds||[]);setCanRequestRefund(!!refundData.canRequest);setCanReviewRefunds(!!refundData.canReview);setFeeWaivers(waiverData.waivers||[]);setCanRequestWaivers(!!waiverData.canRequest);setCanReviewWaivers(!!waiverData.canReview);setCourses(c.courses||[]);setEnrollments(e.enrollments||[]);setSections(sec.sections||[]);setOverview(o.overview||null);setTimetable(t.entries||[]);
      const firstCourse=(c.courses||[])[0];
      if(firstCourse){setAssessmentForm(v=>({...v,courseId:v.courseId||firstCourse.id}));const a=await api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(firstCourse.id)}/assessments`,{cache:"no-store"});setAssessments(a.assessments||[]);}else setAssessments([]);
    } catch(err){setError(err.message||"Institution modules could not be loaded.");}
    finally{setBusy(false);}
  }
  async function loadMoreStudents(){
    if(!institutionId||!studentPagination?.hasMore)return;
    try{
      const page=studentPagination.page+1;
      const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/students?page=${page}&pageSize=100`,{cache:"no-store"});
      setStudents(current=>[...current,...(result.students||[])]);
      setStudentPagination(result.pagination||null);
    }catch(err){setError(err.message||"More students could not be loaded.");}
  }
  async function loadAdmissions(page=1,status=admissionFilter,append=false){
    if(!institutionId)return;
    try{
      const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/admission-requests?page=${page}&pageSize=50&status=${encodeURIComponent(status)}`,{cache:"no-store"});
      setAdmissionApplications(current=>append?[...current,...(result.applications||[])]:result.applications||[]);
      setAdmissionPagination(result.pagination||null);
      setCanReviewAdmissions(result.success!==false&&Array.isArray(result.applications));
      setAdmissionFilter(status);
    }catch(err){setError(err.message||"Admission applications could not be loaded.");}
  }
  useEffect(()=>{load();},[institutionId]);

  async function run(action,success) {
    setBusy(true);setError("");setMessage("");
    try{await action();setMessage(success);await load();return true;}
    catch(err){setError(err.message||"The operation could not be saved.");return false;}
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
  async function createInstallmentSchedule(invoiceId,count,firstDueDate,intervalDays){
    const key=crypto.randomUUID();
    return run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/invoices/${encodeURIComponent(invoiceId)}/installments`,{method:"POST",headers:{"Idempotency-Key":key},body:JSON.stringify({count,firstDueDate,intervalDays,idempotencyKey:key})}),"Fee installment schedule created and reconciled with payments and approved waivers.");
  }
  async function requestFeeWaiver(invoiceId){
    const amount=window.prompt("Fee waiver amount in rupees:");if(amount===null)return;
    const amountPaise=Math.round(Number(amount)*100);if(!Number.isSafeInteger(amountPaise)||amountPaise<1){setError("Enter a valid waiver amount.");return;}
    const category=window.prompt("Category: merit, need_based, government_scheme, staff_child, disability_support, other","need_based");if(!category)return;
    const reason=window.prompt("Reason (minimum 10 characters):");if(reason===null||reason.trim().length<10){setError("A waiver reason of at least 10 characters is required.");return;}
    const key=crypto.randomUUID();await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/invoices/${encodeURIComponent(invoiceId)}/waivers`,{method:"POST",headers:{"Idempotency-Key":key},body:JSON.stringify({amountPaise,category,reason:reason.trim(),idempotencyKey:key})}),"Fee waiver submitted for independent administrator approval.");
  }
  async function reviewFeeWaiver(waiver,status){
    const reviewNote=window.prompt("Add the independent review note:");if(reviewNote===null||reviewNote.trim().length<3)return;
    await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/finance/waivers/${encodeURIComponent(waiver.id)}`,{method:"PATCH",body:JSON.stringify({status,reviewNote})}),status==="approved"?"Fee waiver approved and invoice balance reconciled.":"Fee waiver rejected.");
  }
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
    { title:"ADMINISTRATION", items:[["Students","Student Management"],["Admissions","Admission Review"],["Staff","Staff Management"],["Finance","Finance & Fees"],["Queue","Service Queue"],["Grievances","Grievances & Helpdesk"],["Certificates","Certificates"],["Operations","Departments, Tasks & ERP"],["Audit","Security & Audit History"]] }
  ];
  return <section className="panel institutionModules institutionDashboardShell">
    <div className="eyebrow dark">SECUREID · {institutionLabel.toUpperCase()} MANAGEMENT</div>
    <h2>{tab==="Overview"?`${institutionLabel} Dashboard`:moduleCards.find(item=>item.key===tab)?.title||"Institution module"}</h2>
    <div className="institutionWorkspaceLayout">
      <aside className="institutionSidebar" aria-label={`${institutionLabel} management navigation`}>
        <button type="button" className={tab==="Overview"?"active":""} onClick={()=>setTab("Overview")}><span>▦</span> Dashboard</button>
        {navGroups.map(group=><div className="institutionNavGroup" key={group.title}><small>{group.title}</small>{group.items.map(([key,label])=><button type="button" key={key} className={tab===key?"active":""} onClick={()=>{setMessage("");setError("");setTab(key);}}><span>{key==="Academics"?"▤":key==="Examinations"?"✎":key==="Calendar"?"▦":key==="Library"?"▣":key==="Reports"?"▥":key==="Students"?"♙":key==="Staff"?"♧":key==="HR"?"◷":key==="Finance"?"₹":key==="Queue"?"◉":key==="Grievances"?"☏":"▧"}</span>{label}</button>)}</div>)}
      </aside>
      <main className="institutionWorkspaceMain">
    {tab==="Overview"&&<>
      <section className="institutionDashboardHero">
        <div className="institutionDashboardIdentity"><span className="institutionLogoMark" aria-hidden="true">{institutionName.trim().split(/\s+/).filter(Boolean).slice(0,2).map(part=>part[0].toUpperCase()).join("")||institutionLabel.slice(0,2).toUpperCase()}</span><div><span className="institutionTypePill">{institutionLabel} operations</span><h2>{institutionName||`Your ${institutionLabel.toLowerCase()}`}</h2><p>{isSchool?"A complete view of classes, students, teaching and school operations.":isUniversity?"A coordinated view of academic departments, students, faculty and campus services.":"Your campus operations, student services and academic programs in one place."}</p></div></div>
        <div className="institutionCampusArtwork" aria-hidden="true"><div className="institutionCampusSun"/><div className="institutionCampusBuilding"><span/><span/><span/><span/></div><div className="institutionCampusBase"/></div>
      </section>
      <div className="institutionStatGrid" aria-label={`${institutionLabel} live statistics`}>
        {[{label:isSchool?"Enrolled students":"Students",value:Number(overview?.students||0).toLocaleString("en-IN"),icon:"graduation"},{label:isSchool?"Teachers & staff":"Faculty & staff",value:Number(overview?.staff||0).toLocaleString("en-IN"),icon:"users"},{label:isSchool?"Classes & subjects":isUniversity?"Courses & departments":"Programs & courses",value:Number(overview?.courses||0).toLocaleString("en-IN"),icon:"book"},{label:isSchool?"Fees collected":"Tuition collected",value:money(overview?.collectedPaise),icon:"wallet"}].map(item=><article className="institutionStatCard" key={item.label}><span className="institutionStatIcon"><SecureIcon name={item.icon} size={20}/></span><div><small>{item.label}</small><strong>{overview?item.value:busy?"Loading…":"0"}</strong></div><span className="institutionStatStatus">Live</span></article>)}
      </div>
      <div className="institutionSectionHeading"><div><span className="institutionTypePill">WORKSPACE MODULES</span><h3>Everything your {institutionLabel.toLowerCase()} needs</h3><p>Choose a workspace to view and manage its institution records.</p></div><span className="institutionModuleCount">{moduleCards.length} modules</span></div>
      <div className="institutionModuleLauncherGrid" aria-label={`${institutionLabel} management modules`}>
        {moduleCards.map(item=><button type="button" className="institutionModuleLauncher" key={item.key} onClick={()=>{setMessage("");setError("");setTab(item.key);}}>
          <span className="institutionModuleLauncherIcon"><SecureIcon name={item.icon} size={23} /></span>
          <span className="institutionModuleLauncherCopy"><strong>{item.key==="Staff"?(isSchool?"Teachers & Staff":isUniversity?"Faculty & Staff":"Faculty & Staff"):item.key==="Academics"?(isSchool?"Classes & Sections":isUniversity?"Departments & Courses":"Programs & Courses"):item.key==="Finance"?(isSchool?"Fees & Finance":"Tuition & Finance"):item.title}</strong><small>{item.key==="Academics"&&isSchool?"Set up Nursery, LKG, UKG and Classes 1–12 with sections, attendance, timetables and results.":item.description}</small></span>
          <span className="institutionModuleLauncherAction">Open <span aria-hidden="true">→</span></span>
        </button>)}
      </div>
      <p className="institutionDashboardFootnote">All workspace records stay scoped to {institutionName||`your ${institutionLabel.toLowerCase()}`} membership. Changes are tracked through the institution audit history.</p>
    </>}
    {tab!=="Overview"&&<div className="institutionModuleHeader">
      <button type="button" className="secondary" onClick={()=>{setMessage("");setError("");setTab("Overview");}}>← All institution modules</button>
      <span>Separate workspace · Institution-scoped access</span>
    </div>}
    {busy&&<p>Loading / saving securely…</p>}
    {tab==="Admissions"&&<InstitutionAdmissions applications={admissionApplications} canReview={canReviewAdmissions} reviewAdmission={reviewAdmission} busy={busy} pagination={admissionPagination} onFilterChange={status=>loadAdmissions(1,status,false)} onLoadMore={()=>loadAdmissions((admissionPagination?.page||1)+1,admissionFilter,true)}/>}
    {tab==="Students"&&<InstitutionStudents institutionId={institutionId} institutionType={institutionType} canManageStudents={canManageStudents} students={students} profileDrafts={profileDrafts} setProfileDrafts={setProfileDrafts} saveStudentProfile={saveStudentProfile} promoteStudent={promoteStudent} busy={busy} refreshStudents={load} pagination={studentPagination} loadMoreStudents={loadMoreStudents}/>}
    {tab==="Staff"&&<InstitutionStaff institutionId={institutionId} staff={staff} staffForm={staffForm} setStaffForm={setStaffForm} saveStaff={saveStaff} busy={busy} run={run}/>}
    {tab==="Finance"&&<InstitutionFinance students={students} invoiceForm={invoiceForm} setInvoiceForm={setInvoiceForm} saveInvoice={saveInvoice} invoices={invoices} money={money} paymentForm={paymentForm} setPaymentForm={setPaymentForm} receivePayment={receivePayment} createOnlinePaymentLink={createOnlinePaymentLink} refundPayments={refundPayments} refundRequests={refundRequests} canRequestRefund={canRequestRefund} canReviewRefunds={canReviewRefunds} requestRefund={requestRefund} reviewRefund={reviewRefund} feeWaivers={feeWaivers} canRequestWaivers={canRequestWaivers} canReviewWaivers={canReviewWaivers} requestFeeWaiver={requestFeeWaiver} reviewFeeWaiver={reviewFeeWaiver} createInstallmentSchedule={createInstallmentSchedule} busy={busy}/>}
    {tab==="Academics"&&<InstitutionAcademics institutionType={institutionType} sections={sections} sectionForm={sectionForm} setSectionForm={setSectionForm} saveSection={saveSection} enrollments={enrollments} enrollmentForm={enrollmentForm} setEnrollmentForm={setEnrollmentForm} saveEnrollment={saveEnrollment} withdrawEnrollment={withdrawEnrollment} courses={courses} courseForm={courseForm} setCourseForm={setCourseForm} saveCourse={saveCourse} attendanceForm={attendanceForm} setAttendanceForm={setAttendanceForm} markAttendance={markAttendance} students={students} staff={staff} timetable={timetable} timetableForm={timetableForm} setTimetableForm={setTimetableForm} saveTimetableEntry={saveTimetableEntry} deleteTimetableEntry={deleteTimetableEntry} assessmentForm={assessmentForm} setAssessmentForm={setAssessmentForm} loadAssessments={loadAssessments} saveAssessment={saveAssessment} assessments={assessments} resultForm={resultForm} setResultForm={setResultForm} saveResult={saveResult} busy={busy}/>}
    {tab==="Academics"&&<InstitutionBulkAttendance institutionId={institutionId} courses={courses}/>}
    {tab==="Queue"&&<InstitutionQueue institutionId={institutionId}/>}
    {tab==="Transport"&&<InstitutionTransport institutionId={institutionId} students={students}/>}
    {tab==="Library"&&<InstitutionLibrary institutionId={institutionId} students={students}/>}
    {tab==="Calendar"&&<InstitutionCalendar institutionId={institutionId}/>}
    {tab==="Examinations"&&<InstitutionExaminations institutionId={institutionId} students={students}/>}
    {tab==="Grievances"&&<InstitutionGrievances institutionId={institutionId}/>}
    {tab==="Certificates"&&<InstitutionCertificates institutionId={institutionId}/>}
    {tab==="Reports"&&<InstitutionReports institutionId={institutionId}/>}
    {tab==="Operations"&&<InstitutionOperations institutionId={institutionId} institutionType={institutionType} onNavigate={(next)=>setTab(next)}/>}
    {tab==="Audit"&&<InstitutionAudit institutionId={institutionId}/>}
    {tab==="Homework"&&<InstitutionSchoolPosts institutionId={institutionId} type="homework"/>}
    {tab==="Notices"&&<InstitutionSchoolPosts institutionId={institutionId} type="notice"/>}
    {error&&<p className="collegeAlert error" role="alert">{error}</p>}{message&&<p className="collegeAlert" role="status">{message}</p>}
      </main>
    </div>
  </section>;
}
