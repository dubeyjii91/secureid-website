import { useState } from "react";

const dateLabel=value=>value?new Date(value).toLocaleString(): "—";

export default function InstitutionAdmissions({applications,canReview,reviewAdmission,busy,pagination,onFilterChange,onLoadMore}){
 const [notes,setNotes]=useState({});
 const [expanded,setExpanded]=useState("");
 const [filter,setFilter]=useState("open");
 const rows=applications;
 const pending=pagination?.pendingCount??0;
 if(!canReview)return <section><h3>Admission review</h3><p className="collegePrivacyNote">Only an active Institution Admin can review admission applications. Your current role does not have permission to view applicant details.</p></section>;
 return <section>
  <div className="institutionModuleHeader"><div><h3>Admission applications</h3><p className="collegePrivacyNote">Review student-submitted applications. Approval creates the student's institution membership and student profile.</p></div><strong>{pending} awaiting review</strong></div>
  <div className="institutionModuleHeader">
   <label>Show applications <select value={filter} onChange={event=>{const next=event.target.value;setFilter(next);onFilterChange?.(next);}}><option value="open">Awaiting review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All applications</option></select></label>
  </div>
  {rows.length===0?<p>No applications in this view.</p>:<div className="collegeRequestList">{rows.map(item=><article className="collegeRequest" key={item.id}>
   <div className="institutionModuleHeader"><div><strong>{item.fullName||"Applicant"}</strong><small>{item.studentEmail} · Submitted {dateLabel(item.createdAt)}</small></div><span className="collegeStatus">{String(item.status||"submitted").replaceAll("_"," ")}</span></div>
   <div className="collegeSubmissionForm">
    <p><strong>Course / class:</strong> {item.course||"—"} · <strong>Department:</strong> {item.department||"—"}</p>
    <p><strong>Academic year:</strong> {item.academicYear||"—"} · <strong>Admission year:</strong> {item.admissionYear||"—"}</p>
    <p><strong>Student number:</strong> {item.studentNumber||"Not provided"}</p>
    {item.message&&<p><strong>Applicant note:</strong> {item.message}</p>}
    <button type="button" className="secondary" onClick={()=>setExpanded(expanded===item.id?"":item.id)}>{expanded===item.id?"Hide consent details":"View consent details"}</button>
    {expanded===item.id&&<p className="collegePrivacyNote">Consent version: {item.consentVersion||"—"} · Consented at: {dateLabel(item.consentedAt)}</p>}
   </div>
   {["submitted","needs_correction"].includes(item.status)&&<div className="collegeSubmissionForm">
    <label>Review note<textarea rows="2" maxLength="500" placeholder="Explain the decision or what needs correction (optional for approval)." value={notes[item.id]||""} onChange={event=>setNotes(value=>({...value,[item.id]:event.target.value}))}/></label>
    <div className="institutionModuleHeader">
     <button type="button" className="primary" disabled={busy} onClick={()=>reviewAdmission(item.id,"approved",notes[item.id]||"")}>Approve admission</button>
     <button type="button" className="secondary" disabled={busy||!(notes[item.id]||"").trim()} onClick={()=>reviewAdmission(item.id,"needs_correction",notes[item.id]||"")}>Request correction</button>
     <button type="button" className="secondary" disabled={busy||!(notes[item.id]||"").trim()} onClick={()=>reviewAdmission(item.id,"rejected",notes[item.id]||"")}>Reject</button>
    </div>
   </div>}
   {item.reviewNote&&<p className="collegePrivacyNote"><strong>Last review note:</strong> {item.reviewNote}</p>}
  </article>)}</div>}
  {pagination&&<div className="institutionModuleHeader"><small>Showing {rows.length.toLocaleString("en-IN")} of {(pagination.total||0).toLocaleString("en-IN")} applications · Page {pagination.page}</small>{pagination.hasMore&&<button type="button" className="secondary" disabled={busy} onClick={onLoadMore}>Load more applications</button>}</div>}
 </section>;
}
