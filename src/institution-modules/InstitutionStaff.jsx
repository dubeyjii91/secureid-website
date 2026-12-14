import { useState } from "react";
import api from "../api.js";

const emptyDraft={fullName:"",email:"",employeeCode:"",department:"",designation:""};

export default function InstitutionStaff({institutionId,staff,staffForm,setStaffForm,saveStaff,busy,run}) {
  const [editingId,setEditingId]=useState("");
  const [draft,setDraft]=useState(emptyDraft);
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
