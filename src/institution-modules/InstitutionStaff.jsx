import { useEffect, useState } from "react";
import api from "../api.js";

const emptyDraft={fullName:"",email:"",employeeCode:"",department:"",designation:""};

export default function InstitutionStaff({institutionId,staff,staffForm,setStaffForm,saveStaff,busy,run}) {
  const [editingId,setEditingId]=useState("");
  const [draft,setDraft]=useState(emptyDraft);
  const [workload,setWorkload]=useState([]);
  const [workloadSummary,setWorkloadSummary]=useState({totalWeeklyHours:0,assignments:0,byDepartment:{}});
  const [canManageWorkload,setCanManageWorkload]=useState(false);
  const [workloadForm,setWorkloadForm]=useState({staffId:"",courseTitle:"",department:"",academicYear:"2026-2027",term:"Semester 1",workloadType:"lecture",weeklyHours:"4",notes:""});
  const [workloadError,setWorkloadError]=useState("");
  async function loadWorkload(){
    if(!institutionId)return;
    try{const data=await api(`/api/institutions/${encodeURIComponent(institutionId)}/hr/workload`,{cache:"no-store"});setWorkload(data.workload||[]);setWorkloadSummary(data.summary||{totalWeeklyHours:0,assignments:0,byDepartment:{}});setCanManageWorkload(!!data.canManage);setWorkloadError("");}
    catch(error){setWorkloadError(error.message||"Faculty workload could not be loaded.");}
  }
  useEffect(()=>{loadWorkload();},[institutionId]);
  async function saveWorkload(event){
    event.preventDefault();setWorkloadError("");
    try{await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/hr/workload`,{method:"POST",body:JSON.stringify({...workloadForm,weeklyHours:Number(workloadForm.weeklyHours)})}),"Faculty workload assigned.");setWorkloadForm(v=>({...v,courseTitle:"",weeklyHours:"4",notes:""}));await loadWorkload();}
    catch(error){setWorkloadError(error.message||"Faculty workload could not be saved.");}
  }
  async function changeWorkloadStatus(item,status){
    try{await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/hr/workload/${encodeURIComponent(item.id)}`,{method:"PATCH",body:JSON.stringify({status})}),"Faculty workload updated.");await loadWorkload();}
    catch(error){setWorkloadError(error.message||"Faculty workload could not be updated.");}
  }
  function beginEdit(item){
    setEditingId(item.id);
    setDraft({fullName:item.fullName||"",email:item.email||"",employeeCode:item.employeeCode||"",department:item.department||"",designation:item.designation||""});
  }
  async function saveEdit(event){
    event.preventDefault();
    const id=editingId;
    await run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/staff/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify(draft)}),"Staff details updated.");
    setEditingId("");setDraft(emptyDraft);
  }
  return <>
    <h3>Staff directory</h3>
    <form className="collegeSubmissionForm" onSubmit={saveStaff}>
      <label>Full name<input required minLength={2} maxLength={120} value={staffForm.fullName} onChange={e=>setStaffForm(v=>({...v,fullName:e.target.value}))}/></label>
      <label>Email<input type="email" maxLength={254} value={staffForm.email} onChange={e=>setStaffForm(v=>({...v,email:e.target.value}))}/></label>
      <label>Employee code<input maxLength={60} value={staffForm.employeeCode} onChange={e=>setStaffForm(v=>({...v,employeeCode:e.target.value}))}/></label>
      <label>Department<input maxLength={100} value={staffForm.department} onChange={e=>setStaffForm(v=>({...v,department:e.target.value}))}/></label>
      <label>Designation<input maxLength={100} value={staffForm.designation} onChange={e=>setStaffForm(v=>({...v,designation:e.target.value}))}/></label>
      <button className="primary" disabled={busy}>Add staff record</button>
    </form>

    <section className="institutionModuleSection">
      <div className="institutionModuleHeader"><div><h3>Faculty workload</h3><p>Allocate weekly teaching and institutional hours, and review department workload.</p></div><span className="collegeStatus">{workloadSummary.totalWeeklyHours} weekly hours</span></div>
      {workloadError&&<p role="alert" className="formError">{workloadError}</p>}
      <div className="institutionAnalyticsGrid">
        <article className="institutionAnalyticsCard"><strong>{workloadSummary.assignments}</strong><small>Active assignments</small></article>
        {Object.entries(workloadSummary.byDepartment||{}).map(([department,hours])=><article className="institutionAnalyticsCard" key={department}><strong>{hours}</strong><small>{department} weekly hours</small></article>)}
      </div>
      {canManageWorkload&&<form className="collegeSubmissionForm" onSubmit={saveWorkload}>
        <h4>Assign faculty workload</h4>
        <label>Faculty member<select required value={workloadForm.staffId} onChange={e=>{const person=staff.find(x=>x.id===e.target.value);setWorkloadForm(v=>({...v,staffId:e.target.value,department:person?.department||v.department}));}}><option value="">Select faculty</option>{staff.filter(x=>x.status==="active").map(x=><option key={x.id} value={x.id}>{x.fullName}{x.department?" — "+x.department:""}</option>)}</select></label>
        <label>Course / responsibility<input required minLength={2} maxLength={160} value={workloadForm.courseTitle} onChange={e=>setWorkloadForm(v=>({...v,courseTitle:e.target.value}))}/></label>
        <label>Department<input required maxLength={100} value={workloadForm.department} onChange={e=>setWorkloadForm(v=>({...v,department:e.target.value}))}/></label>
        <label>Academic year<input required pattern="\\d{4}[-/]\\d{4}" value={workloadForm.academicYear} onChange={e=>setWorkloadForm(v=>({...v,academicYear:e.target.value}))}/></label>
        <label>Term / semester<input required maxLength={40} value={workloadForm.term} onChange={e=>setWorkloadForm(v=>({...v,term:e.target.value}))}/></label>
        <label>Work type<select value={workloadForm.workloadType} onChange={e=>setWorkloadForm(v=>({...v,workloadType:e.target.value}))}><option value="lecture">Lecture</option><option value="lab">Laboratory</option><option value="tutorial">Tutorial</option><option value="project">Project supervision</option><option value="administrative">Administrative</option></select></label>
        <label>Hours per week<input required type="number" min="1" max="60" value={workloadForm.weeklyHours} onChange={e=>setWorkloadForm(v=>({...v,weeklyHours:e.target.value}))}/></label>
        <label>Notes<textarea maxLength={500} value={workloadForm.notes} onChange={e=>setWorkloadForm(v=>({...v,notes:e.target.value}))}/></label>
        <button className="primary" disabled={busy||!workloadForm.staffId}>Assign workload</button>
      </form>}
      {workload.length===0?<p className="institutionAnalyticsEmpty">No faculty workload assignments yet.</p>:workload.map(item=><article className="collegeRequest" key={item.id}>
        <strong>{item.staffName} — {item.courseTitle}</strong>
        <small>{item.department} · {item.academicYear} · {item.term} · {item.workloadType} · {item.weeklyHours} hours/week</small>
        {item.notes&&<p>{item.notes}</p>}
        <span className="collegeStatus">{item.status}</span>
        {canManageWorkload&&item.status==="active"&&<div className="institutionModuleHeader"><button type="button" className="secondary" disabled={busy} onClick={()=>changeWorkloadStatus(item,"completed")}>Mark completed</button><button type="button" className="secondary" disabled={busy} onClick={()=>changeWorkloadStatus(item,"cancelled")}>Cancel assignment</button></div>}
        {canManageWorkload&&item.status!=="active"&&<button type="button" className="secondary" disabled={busy} onClick={()=>changeWorkloadStatus(item,"active")}>Reactivate</button>}
      </article>)}
    </section>
    {staff.map(item=><article className="collegeRequest" key={item.id}>
      <strong>{item.fullName}</strong>
      <small>{item.email||"No email"} · {item.employeeCode||"No employee code"} · {item.department||"No department"} · {item.designation||"No designation"}</small>
      <span className="collegeStatus">{item.status}</span>
      {editingId===item.id?<form className="collegeSubmissionForm" onSubmit={saveEdit}>
        <label>Full name<input required minLength={2} maxLength={120} value={draft.fullName} onChange={e=>setDraft(v=>({...v,fullName:e.target.value}))}/></label>
        <label>Email<input type="email" maxLength={254} value={draft.email} onChange={e=>setDraft(v=>({...v,email:e.target.value}))}/></label>
        <label>Employee code<input maxLength={60} value={draft.employeeCode} onChange={e=>setDraft(v=>({...v,employeeCode:e.target.value}))}/></label>
        <label>Department<input maxLength={100} value={draft.department} onChange={e=>setDraft(v=>({...v,department:e.target.value}))}/></label>
        <label>Designation<input maxLength={100} value={draft.designation} onChange={e=>setDraft(v=>({...v,designation:e.target.value}))}/></label>
        <div className="institutionModuleHeader"><button className="primary" disabled={busy}>Save changes</button><button type="button" className="secondary" disabled={busy} onClick={()=>{setEditingId("");setDraft(emptyDraft);}}>Cancel</button></div>
      </form>:<div className="institutionModuleHeader">
        <button type="button" className="secondary" disabled={busy} onClick={()=>beginEdit(item)}>Edit details</button>
        {item.status==="active"&&<button type="button" className="secondary" disabled={busy} onClick={()=>run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/staff/${encodeURIComponent(item.id)}`,{method:"PATCH",body:JSON.stringify({...item,status:"inactive"})}),"Staff record deactivated.")}>Deactivate</button>}
        {item.status==="inactive"&&<button type="button" className="secondary" disabled={busy} onClick={()=>run(()=>api(`/api/institutions/${encodeURIComponent(institutionId)}/staff/${encodeURIComponent(item.id)}`,{method:"PATCH",body:JSON.stringify({...item,status:"active"})}),"Staff record reactivated.")}>Reactivate</button>}
      </div>}
    </article>)}
  </>;
}
