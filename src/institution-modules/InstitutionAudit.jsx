import { useEffect, useMemo, useState } from "react";
import api from "../api.js";

const PAGE_SIZE=25;
function parseDetails(value){
  if(!value)return {};
  if(typeof value==="object")return value;
  try{return JSON.parse(value);}catch{return {summary:String(value)};}
}
function readable(value){
  if(value==null||value==="")return "—";
  if(typeof value==="object")return JSON.stringify(value);
  return String(value);
}
export default function InstitutionAudit({institutionId}){
  const [events,setEvents]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState("");
  const [query,setQuery]=useState("");
  const [action,setAction]=useState("all");
  const [page,setPage]=useState(1);
  async function load(){
    setLoading(true);setError("");
    try{
      const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/operations/audit`,{cache:"no-store"});
      setEvents(Array.isArray(result.events)?result.events:[]);
    }catch(err){setError(err.message||"Institution audit history could not be loaded.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{load();},[institutionId]);
  const actions=useMemo(()=>[...new Set(events.map(item=>item.action).filter(Boolean))].sort(),[events]);
  const filtered=useMemo(()=>{
    const needle=query.trim().toLowerCase();
    return events.filter(item=>{
      if(action!=="all"&&item.action!==action)return false;
      if(!needle)return true;
      const details=parseDetails(item.details);
      return [item.action,item.entityType,item.entityId,JSON.stringify(details),item.createdAt].join(" ").toLowerCase().includes(needle);
    });
  },[events,query,action]);
  const pageCount=Math.max(1,Math.ceil(filtered.length/PAGE_SIZE));
  const visible=filtered.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE);
  useEffect(()=>{setPage(1);},[query,action]);
  return <section className="institutionAuditWorkspace">
    <div className="institutionSectionHeading"><div><span className="institutionTypePill">SECURITY · ACCESS HISTORY</span><h3>Institution audit history</h3><p>Read-only record of institution operations. Sensitive document contents and credentials are not shown here.</p></div><button type="button" className="secondary" onClick={load} disabled={loading}>↻ Refresh</button></div>
    <div className="institutionStatGrid">
      <article className="institutionStatCard"><div><small>Recorded events</small><strong>{events.length.toLocaleString("en-IN")}</strong></div></article>
      <article className="institutionStatCard"><div><small>Event types</small><strong>{actions.length.toLocaleString("en-IN")}</strong></div></article>
      <article className="institutionStatCard"><div><small>Filtered results</small><strong>{filtered.length.toLocaleString("en-IN")}</strong></div></article>
    </div>
    <div className="institutionAuditFilters">
      <label>Search activity<input type="search" value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search action, record or details"/></label>
      <label>Event type<select value={action} onChange={event=>setAction(event.target.value)}><option value="all">All event types</option>{actions.map(item=><option key={item} value={item}>{item.replaceAll("_"," ")}</option>)}</select></label>
    </div>
    {loading?<p>Loading audit history…</p>:error?<p className="collegeAlert error" role="alert">{error}</p>:visible.length===0?<div className="institutionAnalyticsEmpty">No audit events match this filter.</div>:<div className="institutionAuditTableWrap"><table className="institutionAuditTable"><thead><tr><th>Time</th><th>Action</th><th>Record</th><th>Recorded details</th></tr></thead><tbody>{visible.map((item,index)=>{
      const details=parseDetails(item.details);
      return <tr key={item.id||item.createdAt+"-"+item.action+"-"+index}><td>{item.createdAt?new Date(item.createdAt).toLocaleString():"—"}</td><td><strong>{String(item.action||"Event").replaceAll("_"," ")}</strong></td><td>{item.entityType||"—"}{item.entityId?<small>{item.entityId}</small>:null}</td><td>{Object.keys(details).length?Object.entries(details).map(([key,value])=><span className="institutionAuditDetail" key={key}><b>{key.replaceAll("_"," ")}:</b> {readable(value)}</span>):"No additional details"}</td></tr>;
    })}</tbody></table></div>}
    <div className="institutionAuditPagination"><span>Page {page} of {pageCount}</span><div><button type="button" className="secondary" disabled={page<=1} onClick={()=>setPage(value=>Math.max(1,value-1))}>Previous</button><button type="button" className="secondary" disabled={page>=pageCount} onClick={()=>setPage(value=>Math.min(pageCount,value+1))}>Next</button></div></div>
    <p className="institutionDashboardFootnote">Audit entries are retained by SecureID and are not editable or deletable from this workspace. Access is limited by the server to active institution administrators and read-only members with MFA.</p>
  </section>;
}
