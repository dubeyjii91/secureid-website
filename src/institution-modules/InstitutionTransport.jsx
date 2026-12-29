import {useEffect,useState} from "react";
import api from "../api.js";
const today=()=>new Date().toISOString().slice(0,10);
const money=paise=>"₹"+(Number(paise||0)/100).toFixed(2);
export default function InstitutionTransport({institutionId,students=[]}){
 const [data,setData]=useState({vehicles:[],routes:[],stops:[],assignments:[]}),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(""),[message,setMessage]=useState("");
 const [vehicle,setVehicle]=useState({registrationNumber:"",vehicleType:"School bus",capacity:"40",insuranceExpiry:"",permitExpiry:""});
 const [route,setRoute]=useState({routeCode:"",routeName:"",vehicleId:"",driverName:"",driverPhone:"",attendantName:"",attendantPhone:"",startTime:"",endTime:""});
 const [stop,setStop]=useState({routeId:"",stopName:"",sequence:"1",pickupTime:"",dropTime:"",fee:"0"});
 const [assignment,setAssignment]=useState({studentUserId:"",routeId:"",stopId:"",academicYear:String(new Date().getFullYear())+"-"+String((new Date().getFullYear()+1)%100).padStart(2,"0"),effectiveFrom:today()});
 async function load(){setLoading(true);try{const result=await api(`/api/institutions/${encodeURIComponent(institutionId)}/transport`,{cache:"no-store"});setData({vehicles:result.vehicles||[],routes:result.routes||[],stops:result.stops||[],assignments:result.assignments||[]});setError("");}catch(e){setError(e.message||"Transport records could not be loaded.");}finally{setLoading(false);}}
 useEffect(()=>{void load();},[institutionId]);
 async function run(action,success){setBusy(true);setError("");setMessage("");try{await action();setMessage(success);await load();return true;}catch(e){setError(e.message||"Transport action failed.");return false;}finally{setBusy(false);}}
 const post=(path,body)=>api(`/api/institutions/${encodeURIComponent(institutionId)}/transport/${path}`,{method:"POST",body:JSON.stringify(body)});
 const patch=(path,body)=>api(`/api/institutions/${encodeURIComponent(institutionId)}/transport/${path}`,{method:"PATCH",body:JSON.stringify(body)});
 async function saveVehicle(e){e.preventDefault();if(await run(()=>post("vehicles",{...vehicle,capacity:Number(vehicle.capacity)}),"Vehicle added."))setVehicle({registrationNumber:"",vehicleType:"School bus",capacity:"40",insuranceExpiry:"",permitExpiry:""});}
 async function saveRoute(e){e.preventDefault();if(await run(()=>post("routes",route),"Route created."))setRoute({routeCode:"",routeName:"",vehicleId:"",driverName:"",driverPhone:"",attendantName:"",attendantPhone:"",startTime:"",endTime:""});}
 async function saveStop(e){e.preventDefault();if(await run(()=>post(`routes/${encodeURIComponent(stop.routeId)}/stops`,{stopName:stop.stopName,sequence:Number(stop.sequence),pickupTime:stop.pickupTime,dropTime:stop.dropTime,feePaise:Math.round(Number(stop.fee)*100)}),"Stop added."))setStop({routeId:"",stopName:"",sequence:"1",pickupTime:"",dropTime:"",fee:"0"});}
 async function assign(e){e.preventDefault();if(await run(()=>post("assignments",assignment),"Student assigned to route."))setAssignment(v=>({...v,studentUserId:""}));}
 async function change(type,item,status){const path=type==="vehicle"?"vehicles":type==="route"?"routes":type==="stop"?"stops":"assignments";return run(()=>patch(`${path}/${encodeURIComponent(item.id)}`,{status}),`${type} status updated.`);}
 const stopsForAssignment=data.stops.filter(s=>s.routeId===assignment.routeId&&s.status==="active");
 return <section className="institutionTransportWorkspace">
  <div className="institutionSectionHeading"><div><span className="institutionTypePill">CAMPUS TRANSPORT</span><h3>Transport management</h3><p>Manage vehicles, drivers, routes, stops and student allocations with capacity controls.</p></div><span className="institutionModuleCount">{data.assignments.filter(a=>a.status==="active").length} active riders</span></div>
  {error&&<p className="collegeAlert error" role="alert">{error}</p>}{message&&<p className="collegeAlert" role="status">{message}</p>}
  {loading?<p>Loading transport records…</p>:<>
   <div className="institutionModuleGrid">
    <form className="collegeSubmissionForm" onSubmit={saveVehicle}><h3>Add vehicle</h3>
     <label>Registration number<input required value={vehicle.registrationNumber} onChange={e=>setVehicle(v=>({...v,registrationNumber:e.target.value.toUpperCase()}))}/></label>
     <label>Vehicle type<input required value={vehicle.vehicleType} onChange={e=>setVehicle(v=>({...v,vehicleType:e.target.value}))}/></label>
     <label>Capacity<input type="number" min="1" max="100" required value={vehicle.capacity} onChange={e=>setVehicle(v=>({...v,capacity:e.target.value}))}/></label>
     <label>Insurance expiry<input type="date" value={vehicle.insuranceExpiry} onChange={e=>setVehicle(v=>({...v,insuranceExpiry:e.target.value}))}/></label>
     <label>Permit expiry<input type="date" value={vehicle.permitExpiry} onChange={e=>setVehicle(v=>({...v,permitExpiry:e.target.value}))}/></label><button className="primary" disabled={busy}>Add vehicle</button>
    </form>
    <form className="collegeSubmissionForm" onSubmit={saveRoute}><h3>Create route</h3>
     <label>Route code<input required value={route.routeCode} onChange={e=>setRoute(v=>({...v,routeCode:e.target.value.toUpperCase()}))}/></label>
     <label>Route name<input required value={route.routeName} onChange={e=>setRoute(v=>({...v,routeName:e.target.value}))}/></label>
     <label>Vehicle<select required value={route.vehicleId} onChange={e=>setRoute(v=>({...v,vehicleId:e.target.value}))}><option value="">Select vehicle</option>{data.vehicles.filter(v=>v.status==="active").map(v=><option key={v.id} value={v.id}>{v.registrationNumber} · {v.capacity} seats</option>)}</select></label>
     <label>Driver name<input required value={route.driverName} onChange={e=>setRoute(v=>({...v,driverName:e.target.value}))}/></label>
     <label>Driver phone<input value={route.driverPhone} onChange={e=>setRoute(v=>({...v,driverPhone:e.target.value}))}/></label>
     <label>Attendant name<input value={route.attendantName} onChange={e=>setRoute(v=>({...v,attendantName:e.target.value}))}/></label>
     <label>Attendant phone<input value={route.attendantPhone} onChange={e=>setRoute(v=>({...v,attendantPhone:e.target.value}))}/></label>
     <div className="institutionInlineFields"><label>Start time<input type="time" value={route.startTime} onChange={e=>setRoute(v=>({...v,startTime:e.target.value}))}/></label><label>End time<input type="time" value={route.endTime} onChange={e=>setRoute(v=>({...v,endTime:e.target.value}))}/></label></div><button className="primary" disabled={busy||!data.vehicles.some(v=>v.status==="active")}>Create route</button>
    </form>
    <form className="collegeSubmissionForm" onSubmit={saveStop}><h3>Add route stop</h3>
     <label>Route<select required value={stop.routeId} onChange={e=>setStop(v=>({...v,routeId:e.target.value}))}><option value="">Select route</option>{data.routes.filter(r=>r.status==="active").map(r=><option key={r.id} value={r.id}>{r.routeCode} · {r.routeName}</option>)}</select></label>
     <label>Stop name<input required value={stop.stopName} onChange={e=>setStop(v=>({...v,stopName:e.target.value}))}/></label>
     <label>Sequence<input type="number" min="1" max="100" required value={stop.sequence} onChange={e=>setStop(v=>({...v,sequence:e.target.value}))}/></label>
     <div className="institutionInlineFields"><label>Pickup<input type="time" value={stop.pickupTime} onChange={e=>setStop(v=>({...v,pickupTime:e.target.value}))}/></label><label>Drop<input type="time" value={stop.dropTime} onChange={e=>setStop(v=>({...v,dropTime:e.target.value}))}/></label></div>
     <label>Fee (₹)<input type="number" min="0" step="0.01" value={stop.fee} onChange={e=>setStop(v=>({...v,fee:e.target.value}))}/></label><button className="primary" disabled={busy||!stop.routeId}>Add stop</button>
    </form>
    <form className="collegeSubmissionForm" onSubmit={assign}><h3>Assign student</h3>
     <label>Student<select required value={assignment.studentUserId} onChange={e=>setAssignment(v=>({...v,studentUserId:e.target.value}))}><option value="">Select student</option>{students.map(s=><option key={s.userId||s.id} value={s.userId||s.id}>{s.email} · {s.studentNumber||s.program||"Student"}</option>)}</select></label>
     <label>Route<select required value={assignment.routeId} onChange={e=>setAssignment(v=>({...v,routeId:e.target.value,stopId:""}))}><option value="">Select route</option>{data.routes.filter(r=>r.status==="active").map(r=><option key={r.id} value={r.id}>{r.routeCode} · {r.routeName} · {r.vehicleAssignedCount}/{r.capacity}</option>)}</select></label>
     <label>Pickup stop<select required value={assignment.stopId} onChange={e=>setAssignment(v=>({...v,stopId:e.target.value}))}><option value="">Select stop</option>{stopsForAssignment.map(s=><option key={s.id} value={s.id}>{s.sequence}. {s.stopName} · {s.pickupTime||"Time not set"}</option>)}</select></label>
     <label>Academic year<input required value={assignment.academicYear} onChange={e=>setAssignment(v=>({...v,academicYear:e.target.value}))}/></label>
     <label>Effective from<input type="date" required value={assignment.effectiveFrom} onChange={e=>setAssignment(v=>({...v,effectiveFrom:e.target.value}))}/></label>
     <button className="primary" disabled={busy||!students.length||!stopsForAssignment.length}>Assign transport</button>
    </form>
   </div>
   <div className="collegeRequestList"><h3>Fleet</h3>{data.vehicles.length?data.vehicles.map(v=><article className="collegeRequest" key={v.id}><strong>{v.registrationNumber} · {v.vehicleType}</strong><small>{v.capacity} seats · Insurance {v.insuranceExpiry||"Not recorded"} · Permit {v.permitExpiry||"Not recorded"}</small><span className="collegeStatus">{v.status}</span><button className="secondary" disabled={busy} onClick={()=>change("vehicle",v,v.status==="active"?"maintenance":"active")}>{v.status==="active"?"Mark maintenance":"Reactivate"}</button></article>):<p>No vehicles yet.</p>}</div>
   <div className="collegeRequestList"><h3>Routes & stops</h3>{data.routes.length?data.routes.map(r=><article className="collegeRequest" key={r.id}><strong>{r.routeCode} · {r.routeName}</strong><small>{r.registrationNumber} · {r.driverName} · {r.assignedCount} route riders · {r.vehicleAssignedCount}/{r.capacity} vehicle capacity · {r.startTime||"—"}–{r.endTime||"—"}</small><span className="collegeStatus">{r.status}</span>{data.stops.filter(s=>s.routeId===r.id).map(s=><div key={s.id}><small>{s.sequence}. {s.stopName} · Pickup {s.pickupTime||"—"} · Drop {s.dropTime||"—"} · {money(s.feePaise)} · {s.status}</small><button className="secondary" disabled={busy||data.assignments.some(a=>a.stopId===s.id&&a.status==="active")} onClick={()=>change("stop",s,s.status==="active"?"inactive":"active")}>{s.status==="active"?"Pause stop":"Activate stop"}</button></div>)}<button className="secondary" disabled={busy||Number(r.assignedCount)>0} onClick={()=>change("route",r,r.status==="active"?"inactive":"active")}>{r.status==="active"?"Pause route":"Activate route"}</button></article>):<p>No routes yet.</p>}</div>
   <div className="collegeRequestList"><h3>Student transport roster</h3>{data.assignments.length?data.assignments.map(a=><article className="collegeRequest" key={a.id}><strong>{a.studentEmail} · {a.routeCode}</strong><small>{a.routeName} · {a.registrationNumber} · {a.stopName} · Pickup {a.pickupTime||"—"} · {a.academicYear} · {money(a.feePaise)}</small><span className="collegeStatus">{a.status}</span>{a.status==="active"&&<button className="secondary" disabled={busy} onClick={()=>change("assignment",a,"inactive")}>Remove from route</button>}</article>):<p>No student assignments yet.</p>}</div>
  </>}
 </section>;
}
