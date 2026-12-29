import { useEffect, useMemo, useState } from "react";
import api from "../api.js";

const STATUSES=["present","absent","late","excused"];
export default function InstitutionBulkAttendance({institutionId,courses=[]}) {
  const [courseId,setCourseId]=useState("");
  const [date,setDate]=useState(new Date().toISOString().slice(0,10));
  const [roster,setRoster]=useState([]);
  const [statuses,setStatuses]=useState({});
  const [search,setSearch]=useState("");
  const [loading,setLoading]=useState(false);
  const [saving,setSaving]=useState(false);
  const [error,setError]=useState("");
  const [notice,setNotice]=useState("");
  useEffect(()=>{if(!courses.some(item=>item.id===courseId))setCourseId(courses[0]?.id||"");},[courses,courseId]);
  useEffect(()=>{
    let cancelled=false;
    async function load(){
      if(!institutionId||!courseId||!date)return;
      setLoading(true);setError("");setNotice("");
      try{
        const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(courseId)}/attendance/roster?date=${encodeURIComponent(date)}`,{cache:"no-store"});
        if(cancelled)return;
        const rows=result.roster||[];setRoster(rows);
        setStatuses(Object.fromEntries(rows.map(row=>[row.studentUserId,row.attendanceStatus||"present"])));
      }catch(err){if(!cancelled){setRoster([]);setError(err.message||"Course roster could not be loaded.");}}
      finally{if(!cancelled)setLoading(false);}
    }
    void load();return()=>{cancelled=true;};
  },[institutionId,courseId,date]);
  const visible=useMemo(()=>roster.filter(row=>(row.studentEmail+" "+row.studentNumber).toLowerCase().includes(search.trim().toLowerCase())),[roster,search]);
  function setAll(status){setStatuses(current=>Object.fromEntries(roster.map(row=>[row.studentUserId,status])));}
  async function save(event){
    event.preventDefault();if(!courseId||!roster.length)return;
    setSaving(true);setError("");setNotice("");
    try{
      const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/courses/${encodeURIComponent(courseId)}/attendance/bulk`,{method:"POST",body:JSON.stringify({date,records:roster.map(row=>({studentUserId:row.studentUserId,status:statuses[row.studentUserId]||"present"}))})});
      setNotice(`Attendance saved for ${result.savedCount} students.`);
    }catch(err){setError(err.message||"Attendance could not be saved.");}
    finally{setSaving(false);}
  }
  return <section className="institutionBulkAttendance">
    <h3>Bulk class attendance</h3>
    <p className="collegePrivacyNote">Load the complete active course roster, mark everyone together, and save the date's attendance in one transaction. Existing entries for this course and date are updated safely.</p>
    <form className="collegeSubmissionForm" onSubmit={save}>
      <label>Course<select required value={courseId} onChange={event=>setCourseId(event.target.value)}><option value="">Select course</option>{courses.map(course=><option key={course.id} value={course.id}>{course.courseCode} · {course.title}</option>)}</select></label>
      <label>Attendance date<input type="date" required value={date} onChange={event=>setDate(event.target.value)}/></label>
      {error?<p className="collegeAlert error" role="alert">{error}</p>:null}
      {notice?<p className="collegeAlert" role="status">{notice}</p>:null}
      {loading?<p>Loading complete course roster…</p>:null}
      {!loading&&courseId&&roster.length===0?<p>No active enrolled students found for this course.</p>:null}
      {roster.length>0?<>
        <div className="institutionBulkAttendanceToolbar">
          <strong>{roster.length.toLocaleString("en-IN")} enrolled students</strong>
          <div><button type="button" className="secondary" onClick={()=>setAll("present")} disabled={saving}>All present</button><button type="button" className="secondary" onClick={()=>setAll("absent")} disabled={saving}>All absent</button></div>
        </div>
        <label>Find student<input type="search" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Search email or student number"/></label>
        <div className="institutionBulkAttendanceRoster">{visible.map(row=><div className="institutionBulkAttendanceRow" key={row.studentUserId}>
          <div><strong>{row.studentNumber||row.studentEmail}</strong><small>{row.studentNumber?row.studentEmail:"Active course enrolment"}</small></div>
          <select aria-label={`Attendance for ${row.studentEmail}`} value={statuses[row.studentUserId]||"present"} onChange={event=>setStatuses(current=>({...current,[row.studentUserId]:event.target.value}))}>{STATUSES.map(status=><option key={status} value={status}>{status[0].toUpperCase()+status.slice(1)}</option>)}</select>
        </div>)}</div>
        <button className="primary" type="submit" disabled={saving||loading}>{saving?"Saving class attendance…":`Save attendance for ${roster.length} students`}</button>
      </>:null}
    </form>
  </section>;
}
