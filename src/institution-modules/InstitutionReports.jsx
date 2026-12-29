const reports=[["admissions","Admission requests & decisions"],["students","Student directory"],["attendance","Student course attendance"],["qr-attendance","QR staff check-in history"],["finance","Fee ledger"],["library","Library circulation"],["examinations","Examination results"],["grievances","Grievance service levels"],["hostel","Hostel occupancy & allocations"],["staff","Staff directory"],["staff-attendance","Staff attendance"],["leave","Staff leave requests"],["payroll","Payroll ledger"],["workload","Faculty workload"],["queue","Service queue history"],["appointments","Service appointments"],["calendar","Academic calendar"],["transport","Student transport roster"],];
export default function InstitutionReports({institutionId}){
 return <section className="institutionReportsWorkspace">
  <p className="lead">Export institution-scoped operational reports as CSV files. Access is restricted to active institution administrators and each export is recorded in the audit log.</p>
  <div className="collegeRequestList">{reports.map(([key,label])=><article className="collegeRequest" key={key}><strong>{label}</strong><small>CSV export · Current saved records</small><a className="secondary" href={`/api/institutions/${encodeURIComponent(institutionId)}/reports/${key}.csv`} download>Download report</a></article>)}</div>
 </section>;
}
