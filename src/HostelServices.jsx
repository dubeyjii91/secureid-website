import { useEffect, useMemo, useState } from "react";
import api from "./api.js";

const maintenanceCategories=["electrical","plumbing","cleaning","furniture","security","internet","other"];

export default function HostelServices({ memberships=[] }) {
  const active=memberships.filter(item=>item.status==="active"&&item.institutionId);
  const institutions=useMemo(()=>Array.from(new Map(active.map(item=>[item.institutionId,item])).values()),[memberships]);
  const [institutionId,setInstitutionId]=useState("");
  const [maintenance,setMaintenance]=useState([]);
  const [canSubmitMaintenance,setCanSubmitMaintenance]=useState(false);
  const [visitors,setVisitors]=useState([]);
  const [allocations,setAllocations]=useState([]);
  const [maintenanceDraft,setMaintenanceDraft]=useState({category:"plumbing",priority:"normal",description:""});
  const [visitorDraft,setVisitorDraft]=useState({allocationId:"",visitorName:"",relationship:"",visitorPhone:"",purpose:"",vehicleNumber:""});
  const [reviewNotes,setReviewNotes]=useState({});
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");

  useEffect(()=>{if(!institutions.some(item=>item.institutionId===institutionId))setInstitutionId(institutions[0]?.institutionId||"");},[institutions,institutionId]);
  const membership=institutions.find(item=>item.institutionId===institutionId);
  const canManage=membership&&["institution_admin","warden"].includes(membership.role);
  const canView=membership&&["institution_admin","warden","reviewer","read_only"].includes(membership.role);
  const activeAllocations=allocations.filter(item=>item.allocationStatus==="allocated"&&item.checkedInAt&&!item.checkedOutAt);

  async function load(){
    if(!institutionId||!membership)return;
    setLoading(true);setError("");
    try{
      const maintenanceData=await api("/api/institutions/hostel-maintenance?institutionId="+encodeURIComponent(institutionId),{cache:"no-store"});
      setMaintenance(maintenanceData.requests||[]);setCanSubmitMaintenance(!!maintenanceData.canSubmit);
      if(canView){
        const ops=await api("/api/institutions/hostel-operations?institutionId="+encodeURIComponent(institutionId),{cache:"no-store"});
        setAllocations(ops.allocations||[]);
      }else setAllocations([]);
      if(["institution_admin","warden","read_only"].includes(membership.role)){
        const visitorData=await api("/api/institutions/hostel-visitors?institutionId="+encodeURIComponent(institutionId),{cache:"no-store"});
        setVisitors(visitorData.visitors||[]);
      }else setVisitors([]);
    }catch(err){setError(err.message||"Hostel services could not be loaded.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();},[institutionId,membership?.role]);

  async function run(action,success){
    setSaving(true);setError("");setMessage("");
    try{await action();setMessage(success);await load();}
    catch(err){setError(err.message||"Hostel service action failed.");}
    finally{setSaving(false);}
  }
  function submitMaintenance(event){
    event.preventDefault();
    return run(()=>api("/api/institutions/hostel-maintenance",{method:"POST",body:JSON.stringify({institutionId,...maintenanceDraft})}),"Maintenance request submitted to the warden.");
  }
  function checkInVisitor(event){
    event.preventDefault();
    return run(()=>api("/api/institutions/hostel-visitors",{method:"POST",body:JSON.stringify({institutionId,...visitorDraft})}),"Visitor checked in and logged.");
  }
  function checkoutVisitor(visitorId){
    return run(()=>api("/api/institutions/hostel-visitors/"+encodeURIComponent(visitorId)+"/check-out",{method:"PATCH"}),"Visitor checkout recorded.");
  }
  function updateMaintenance(request,status){
    const reviewNote=String(reviewNotes[request.id]||"").trim();
    if(reviewNote.length<3){setError("Add a short maintenance update note before changing status.");return;}
    return run(()=>api("/api/institutions/hostel-maintenance/"+encodeURIComponent(request.id),{method:"PATCH",body:JSON.stringify({status,reviewNote})}),"Maintenance request updated.");
  }

  if(!institutions.length)return null;
  return <section className="hostelApplications hostelServiceWorkspace">
    <h3>Hostel visitors & maintenance</h3>
    <p className="collegePrivacyNote">Visitor entry/exit and resident maintenance tickets are institution-scoped and audited.</p>
    {institutions.length>1&&<label>Institution<select value={institutionId} onChange={event=>setInstitutionId(event.target.value)}>{institutions.map(item=><option key={item.institutionId} value={item.institutionId}>{item.institutionName}</option>)}</select></label>}
    {error&&<p role="alert" className="error">{error}</p>}{message&&<p role="status" className="success">{message}</p>}
    {loading?<p>Loading hostel services…</p>:null}
    {membership?.role==="student"&&canSubmitMaintenance&&<form className="collegeSubmissionForm" onSubmit={submitMaintenance}>
      <h4>Report a hostel maintenance issue</h4>
      <label>Issue category<select value={maintenanceDraft.category} onChange={event=>setMaintenanceDraft(value=>({...value,category:event.target.value}))}>{maintenanceCategories.map(category=><option key={category} value={category}>{category.replaceAll("_"," ")}</option>)}</select></label>
      <label>Priority<select value={maintenanceDraft.priority} onChange={event=>setMaintenanceDraft(value=>({...value,priority:event.target.value}))}>{["low","normal","high","urgent"].map(priority=><option key={priority} value={priority}>{priority}</option>)}</select></label>
      <label>Describe the issue<textarea required minLength={10} maxLength={1200} rows={3} value={maintenanceDraft.description} onChange={event=>setMaintenanceDraft(value=>({...value,description:event.target.value}))} placeholder="Describe the room, fixture or safety issue and where it occurs."/></label>
      <button type="submit" className="primary" disabled={saving||maintenanceDraft.description.trim().length<10}>Submit maintenance request</button>
    </form>}
    {membership?.role==="student"&&!canSubmitMaintenance&&<p className="collegePrivacyNote">A current hostel bed allocation is required before you can report a maintenance issue.</p>}
    {canManage&&<form className="collegeSubmissionForm" onSubmit={checkInVisitor}>
      <h4>Visitor check-in register</h4>
      <label>Resident / bed allocation<select required value={visitorDraft.allocationId} onChange={event=>setVisitorDraft(value=>({...value,allocationId:event.target.value}))}>
        <option value="">Choose a currently checked-in resident</option>
        {activeAllocations.map(item=><option key={item.allocationId} value={item.allocationId}>{item.buildingName} · Room {item.roomNumber} · Bed {item.bedLabel} · {item.studentUserId}</option>)}
      </select></label>
      <label>Visitor name<input required minLength={2} maxLength={100} value={visitorDraft.visitorName} onChange={event=>setVisitorDraft(value=>({...value,visitorName:event.target.value}))}/></label>
      <label>Relationship to resident<input required minLength={2} maxLength={60} value={visitorDraft.relationship} onChange={event=>setVisitorDraft(value=>({...value,relationship:event.target.value}))} placeholder="Parent, guardian, relative…"/></label>
      <label>Purpose of visit<input required minLength={5} maxLength={300} value={visitorDraft.purpose} onChange={event=>setVisitorDraft(value=>({...value,purpose:event.target.value}))}/></label>
      <label>Visitor phone (optional)<input maxLength={20} value={visitorDraft.visitorPhone} onChange={event=>setVisitorDraft(value=>({...value,visitorPhone:event.target.value}))}/></label>
      <label>Vehicle number (optional)<input maxLength={24} value={visitorDraft.vehicleNumber} onChange={event=>setVisitorDraft(value=>({...value,vehicleNumber:event.target.value}))}/></label>
      <button type="submit" className="primary" disabled={saving||!visitorDraft.allocationId||!activeAllocations.length}>Record visitor entry</button>
      {!activeAllocations.length&&<p className="collegePrivacyNote">Only currently checked-in residents can receive visitor entries.</p>}
    </form>}
    {["institution_admin","warden","read_only"].includes(membership?.role)&&<div className="collegeRequestList">
      <h4>Visitor register</h4>
      {visitors.length===0?<p className="lead">No visitor entries recorded.</p>:visitors.map(visitor=><article className="collegeRequest" key={visitor.id}>
        <strong>{visitor.visitorName} · {visitor.relationship}</strong><small>{visitor.buildingName} · Room {visitor.roomNumber} · Resident {visitor.studentEmail}</small>
        <small>{visitor.purpose}{visitor.visitorPhone?" · "+visitor.visitorPhone:""}{visitor.vehicleNumber?" · "+visitor.vehicleNumber:""}</small>
        <span className="collegeStatus">{visitor.checkedOutAt?"checked out":"checked in"}</span>
        <small>Entry: {new Date(visitor.checkedInAt).toLocaleString()}{visitor.checkedOutAt?" · Exit: "+new Date(visitor.checkedOutAt).toLocaleString():""}</small>
        {canManage&&!visitor.checkedOutAt&&<button type="button" className="secondary" disabled={saving} onClick={()=>checkoutVisitor(visitor.id)}>Record visitor checkout</button>}
      </article>)}
    </div>}
    <div className="collegeRequestList">
      <h4>{membership?.role==="student"?"My maintenance requests":"Maintenance queue"}</h4>
      {maintenance.length===0?<p className="lead">No maintenance requests recorded.</p>:maintenance.map(request=><article className="collegeRequest" key={request.id}>
        <strong>{request.category.replaceAll("_"," ")} · {request.priority}</strong><span className="collegeStatus">{request.status.replaceAll("_"," ")}</span>
        <small>{request.buildingName} · Room {request.roomNumber} · {request.studentEmail}</small><p>{request.description}</p>
        {request.reviewNote&&<small>Warden update: {request.reviewNote}</small>}
        <small>Submitted {new Date(request.createdAt).toLocaleString()}{request.resolvedAt?" · Closed "+new Date(request.resolvedAt).toLocaleString():""}</small>
        {canManage&&!["resolved","rejected"].includes(request.status)&&<div className="collegeReviewActions">
          <label>Update note<textarea rows={2} maxLength={500} value={reviewNotes[request.id]||""} onChange={event=>setReviewNotes(value=>({...value,[request.id]:event.target.value}))} placeholder="Work assigned, findings or resolution."/></label>
          <div className="collegeReviewButtons">{["acknowledged","in_progress","resolved","rejected"].map(status=><button key={status} type="button" className="secondary" disabled={saving} onClick={()=>updateMaintenance(request,status)}>{status.replaceAll("_"," ")}</button>)}</div>
        </div>}
      </article>)}
    </div>
  </section>;
}
