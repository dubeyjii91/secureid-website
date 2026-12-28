import React from "react";

const portals = [
  { name: "Bihar Post-Matric Scholarship · BC / EBC", authority: "Education Department, Government of Bihar", summary: "Official student portal for eligible Bihar BC/EBC post-matric scholarship applications. Check the latest notice and application window before starting.", url: "https://pmsonline.bihar.gov.in/" },
  { name: "Bihar Post-Matric Scholarship · SC / ST", authority: "Education Department, Government of Bihar", summary: "Separate official application route for eligible Bihar SC/ST students. Confirm current dates, course mapping and institution requirements on the portal.", url: "https://scstpmsonline.bihar.gov.in/" },
  { name: "Jharkhand e-Kalyan", authority: "Government of Jharkhand", summary: "Official scholarship gateway for eligible Jharkhand domicile students. Scheme windows and required documents vary by programme.", url: "https://ekalyan.cgg.gov.in/" },
  { name: "National Scholarship Portal", authority: "Government of India", summary: "Browse central and participating state scholarship schemes, guidelines and scheme-specific application windows.", url: "https://scholarships.gov.in/Students" }
];

export default function PublicScholarships({ onRegister }) {
  return <section className="publicScholarshipSection" id="scholarships">
    <div className="publicScholarshipIntro"><span className="publicEyebrow">SCHOLARSHIP INFORMATION</span><h2>Start with official scholarship sources.</h2><p>Explore government scholarship gateways before applying. Scheme eligibility, dates, documents and final decisions are controlled by the relevant authority — always read the latest official notice.</p></div>
    <div className="publicScholarshipGrid">{portals.map(portal => <article className="publicScholarshipCard" key={portal.name}>
      <span className="publicScholarshipAuthority">{portal.authority}</span><h3>{portal.name}</h3><p>{portal.summary}</p>
      <a href={portal.url} target="_blank" rel="noopener noreferrer">Open official portal ↗</a>
    </article>)}</div>
    <div className="publicScholarshipNotice"><strong>Stay safe while applying</strong><p>SecureID does not collect government-portal passwords, OTPs, bank PINs or payment credentials, and it does not submit scholarship applications on your behalf. Apply only on the official portal and never pay an agent for guaranteed selection.</p><button type="button" className="publicDiscoveryPrimary" onClick={onRegister}>Create a SecureID account →</button></div>
  </section>;
}
