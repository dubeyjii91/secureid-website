import React, { useEffect, useMemo, useState } from "react";
import "./public-home.css";
import PublicScholarships from "./PublicScholarships.jsx";

const groups = [
  {
    id: "personal",
    eyebrow: "FOR EVERYDAY USERS",
    title: "Your identity. Your documents. Your control.",
    description: "A private workspace for managing identity details, documents and secure sharing.",
    features: [
      ["Identity Profile", "Keep personal, contact, family, education and important identity details together.", "Website + app", "Personal account"],
      ["Encrypted Document Vault", "Organise important documents, review expiry details and keep files in your private vault.", "Website + app", "Personal account"],
      ["Universal SmartFill", "Review saved details and map them into supported online forms with your consent.", "Website + browser extension", "Personal account"],
      ["Selective ID Sharing", "Choose exactly which identity claims or institution credentials to share with a time-limited link.", "Website + app", "Personal account + MFA"],
      ["Scholarship Finder", "Explore scholarship information, eligibility filters and official government portal links.", "Website + app", "Personal account"],
      ["Safety Check", "Review website addresses for common phishing indicators before entering sensitive details.", "Website", "Personal account"],
      ["Emergency Wallet Lock", "Pause identity sharing when you need to protect your account.", "Website + app", "Personal account"],
      ["Parent Portal", "View linked child's published attendance, fee, homework and result information.", "Website + app", "Active parent link"],
    ],
  },
  {
    id: "institution",
    eyebrow: "FOR SCHOOLS & COLLEGES",
    title: "One connected workspace for institution teams.",
    description: "A role-based institution workspace for authorised principals, administrators, teachers and wardens.",
    features: [
      ["Admissions & Enrolment", "Manage admission requests, student records, review decisions and bulk CSV enrolment.", "Website + app", "Institution membership"],
      ["Student & Staff Directory", "Maintain student and staff records with institution-scoped access.", "Website + app", "Institution membership"],
      ["Academics & Attendance", "Organise classes, subjects, timetables, attendance and academic records.", "Website + app", "Authorised staff"],
      ["Exams, Results & Certificates", "Manage examination workflows, publish results and issue institution certificates.", "Website + app", "Authorised staff"],
      ["Fees & Finance", "Track institution fee records and finance workflows.", "Website", "Authorised staff"],
      ["Homework, Notices & Calendar", "Coordinate assignments, circulars, events and academic dates.", "Website + app", "Authorised staff"],
      ["Library & Student Services", "Manage catalogue, loans, reservations, grievances, queues and appointments.", "Website + app", "Authorised staff"],
      ["Hostel & Warden Operations", "Manage room inventory, occupancy, bed allocation and hostel records.", "Website + app", "Warden permission"],
      ["Reports & Department Tasks", "Review reports, exports, department tasks and operational activity.", "Website + app", "Authorised staff"],
      ["Scholarship Management", "Publish institution scholarships and review student applications with consent-based document access.", "Website + app", "Authorised staff"],
      ["Faculty Workload & Staff Workspace", "Coordinate faculty workload, staff attendance and leave workflows with institution-scoped permissions.", "Website", "Authorised staff"],
      ["Homework & Assignments", "Publish class assignments and let students follow their assigned work.", "Website + app", "Authorised staff"],
      ["Notices, Circulars & School Posts", "Publish institution announcements and school updates for the right audience.", "Website + app", "Authorised staff"],
      ["Academic Calendar & Events", "Coordinate academic dates, scheduled events and institution calendars.", "Website + app", "Authorised staff"],
      ["Examination Management", "Manage examination schedules, assessment workflows and published results.", "Website + app", "Authorised staff"],
      ["Certificates & Credential Sharing", "Issue institution certificates and support controlled sharing with revocation checks.", "Website + app", "Authorised staff"],
      ["Grievances & Helpdesk", "Receive student concerns, manage replies and track resolution.", "Website + app", "Authorised staff"],
      ["Service Queue & Appointments", "Manage service counters, queue tokens and student appointment requests.", "Website + app", "Authorised staff"],
      ["Library Catalogue & Reservations", "Manage catalogue inventory, active loans, reservations and library services.", "Website + app", "Authorised staff"],
      ["Department Tasks & ERP Connections", "Assign department tasks, review progress and configure institution integrations.", "Website + app", "Authorised staff"],
      ["QR Staff Attendance", "Use the mobile camera for institution QR check-in and attendance sessions.", "Android app", "Authorised staff + device access"],
      ["Student Hostel Applications", "Submit hostel requests and review approved room or bed allocations.", "Android app", "Student membership / warden review"],
      ["Institution Lifecycle Controls", "Suspend or reactivate institution access while preserving required academic and audit records.", "Website", "SecureID Owner only"],
    ],
  },
  {
    id: "platform",
    eyebrow: "SECURITY & PLATFORM",
    title: "Designed around trust and accountability.",
    description: "Security, privacy and platform-level controls that support the SecureID experience.",
    features: [
      ["Account Security & MFA", "Protect sign-in with email verification, multi-factor authentication and session controls.", "Website + app", "Personal account"],
      ["Activity & Audit History", "Review account security activity and institution actions according to your permissions.", "Website + app", "Role-dependent"],
      ["Owner Console", "Manage institution partnerships, subscriptions, sponsorship records and platform administration.", "Website", "SecureID Owner only"],
      ["Institution Plans & Sponsorships", "Explore institution partnership and sponsorship information. Paid activation requires separate approval.", "Website", "Owner-managed"],
    ],
  },
];

const featureIcons = {
  "Identity Profile": "🪪",
  "Encrypted Document Vault": "📁",
  "Universal SmartFill": "✨",
  "Selective ID Sharing": "🔐",
  "Scholarship Finder": "🎓",
  "Safety Check": "🛡️",
  "Emergency Wallet Lock": "🚨",
  "Parent Portal": "👨‍👩‍👧",
  "Admissions & Enrolment": "📝",
  "Student & Staff Directory": "👥",
  "Academics & Attendance": "📚",
  "Exams, Results & Certificates": "🏅",
  "Fees & Finance": "💳",
  "Homework, Notices & Calendar": "📅",
  "Library & Student Services": "📖",
  "Hostel & Warden Operations": "🏠",
  "Reports & Department Tasks": "📊",
  "Scholarship Management": "🎯",
  "Faculty Workload & Staff Workspace": "🧑‍🏫",
  "Homework & Assignments": "✏️",
  "Notices, Circulars & School Posts": "📢",
  "Academic Calendar & Events": "🗓️",
  "Examination Management": "🧾",
  "Certificates & Credential Sharing": "📜",
  "Grievances & Helpdesk": "🤝",
  "Service Queue & Appointments": "🎫",
  "Library Catalogue & Reservations": "📚",
  "Department Tasks & ERP Connections": "⚙️",
  "QR Staff Attendance": "📷",
  "Student Hostel Applications": "🛏️",
  "Institution Lifecycle Controls": "🏛️",
  "Account Security & MFA": "🔑",
  "Activity & Audit History": "🧭",
  "Owner Console": "🛠️",
  "Institution Plans & Sponsorships": "🤝"
};

function FeatureCard({ feature, onLogin, onLearnMore }) {
  const [name, detail, platform, access] = feature;
  return (
    <article className="publicFeatureCard">
      <div className="publicFeatureIcon" aria-hidden="true">{featureIcons[name] || "✦"}</div>
      <div className="publicFeatureBody">
        <div className="publicFeatureTop"><h3>{name}</h3><span className="publicPreviewTag">Preview</span></div>
        <p>{detail}</p>
        <div className="publicFeatureMeta"><span>{platform}</span><span>{access}</span></div>
        <div className="publicFeatureActions"><button type="button" className="publicFeatureLearn" onClick={() => onLearnMore(feature)}>Learn more <span aria-hidden="true">→</span></button><button type="button" className="publicFeatureAction" onClick={onLogin}>Sign in to use <span aria-hidden="true">→</span></button></div>
      </div>
    </article>
  );
}


function FeatureDetailPage({ feature, onBack, onLogin }) {
  const [name, description, platforms, access] = feature;
  const isInstitution = /institution|student|staff|academic|hostel|admission|faculty|teacher|library|fees|exam|homework|grievance|queue|department|parent/i.test(name);
  const isSecurity = /security|mfa|audit|sharing|lock|safety|credential/i.test(name);
  const steps = isInstitution
    ? ["Sign in with your SecureID account.", "Open the institution workspace linked to your approved membership.", "Use only the modules and records allowed by your assigned role."]
    : isSecurity
      ? ["Sign in to your SecureID account.", "Open the relevant security or sharing control.", "Review the information or action and confirm it yourself."]
      : ["Create or sign in to your SecureID account.", "Open the relevant personal workspace.", "Review your information and choose the action you want to take."];
  return (
    <main className="publicFeatureDetail">
      <button type="button" className="publicDetailBack" onClick={onBack}>← Back to all features</button>
      <div className="publicDetailHero">
        <span className="publicEyebrow">SECUREID FEATURE GUIDE</span>
        <div className="publicDetailIcon" aria-hidden="true">{featureIcons[name] || "✦"}</div>
        <h1>{name}</h1>
        <p>{description}</p>
        <div className="publicDetailMeta"><span>{platforms}</span><span>{access}</span></div>
        <button type="button" className="publicPrimary" onClick={onLogin}>Sign in to continue →</button>
      </div>
      <div className="publicDetailGrid">
        <section><span className="publicEyebrow">WHAT IT IS FOR</span><h2>A focused workspace for {name.toLowerCase()}.</h2><p>{description} SecureID keeps this capability within the relevant account or institution workspace rather than exposing private records on the public homepage.</p></section>
        <section><span className="publicEyebrow">HOW TO ACCESS</span><h2>Three simple steps</h2><ol>{steps.map((step, index) => <li key={step}><b>0{index + 1}</b><span>{step}</span></li>)}</ol></section>
        <section className="publicDetailWide"><span className="publicEyebrow">ACCESS & PRIVACY</span><h2>Access follows your permissions.</h2><p><strong>Availability:</strong> {platforms}.</p><p><strong>Who can use it:</strong> {access}.</p><p>Signing in does not automatically grant institution privileges. Institution records remain subject to active membership and assigned permissions. Personal information and documents are not made public by viewing this guide.</p></section>
      </div>
      <div className="publicDetailFooter"><div><h2>Ready to use SecureID?</h2><p>Sign in to see the features available to your account and permissions.</p></div><button type="button" className="publicPrimary" onClick={onLogin}>Sign in →</button></div>
    </main>
  );
}

export default function PublicHome({ onLogin, onRegister, onLegal }) {
  const [selectedFeature, setSelectedFeature] = useState(null);
  const [institutions, setInstitutions] = useState([]);
  const [institutionQuery, setInstitutionQuery] = useState("");
  const [institutionType, setInstitutionType] = useState("all");
  const [expandedInstitution, setExpandedInstitution] = useState("");
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState("");
  useEffect(() => {
    let active = true;
    fetch("/api/public/institutions", { headers: { Accept: "application/json" } })
      .then(async response => { const data = await response.json().catch(() => ({})); if (!response.ok) throw new Error(data.message || "Institution directory is temporarily unavailable."); return data; })
      .then(data => { if (active) setInstitutions(Array.isArray(data.institutions) ? data.institutions : []); })
      .catch(error => { if (active) setDirectoryError(error.message || "Institution directory is temporarily unavailable."); })
      .finally(() => { if (active) setDirectoryLoading(false); });
    return () => { active = false; };
  }, []);
  const visibleInstitutions = useMemo(() => {
    const query = institutionQuery.trim().toLowerCase();
    return institutions.filter(item => {
      const type = String(item.institutionType || "").toLowerCase();
      const matchesType = institutionType === "all" || type.includes(institutionType);
      const haystack = [item.name, item.address, item.affiliation, item.institutionType].join(" ").toLowerCase();
      return matchesType && (!query || haystack.includes(query));
    });
  }, [institutions, institutionQuery, institutionType]);
  if (selectedFeature) return <div className="publicHome"><FeatureDetailPage feature={selectedFeature} onBack={() => setSelectedFeature(null)} onLogin={onLogin} /></div>;
  return (
    <div className="publicHome">
      <header className="publicHeader">
        <a className="publicBrand" href="/" aria-label="SecureID home"><span className="publicBrandMark">S</span><span><strong>SecureID</strong><small>Identity & document platform</small></span></a>
        <nav className="publicNav" aria-label="Main navigation">
          <a href="#features">Features</a><a href="#how-it-works">How it works</a><a href="#find-institution">Find your institution</a>
          <button type="button" className="publicNavLogin" onClick={onLogin}>Sign in</button>
          <button type="button" className="publicNavRegister" onClick={onRegister}>Create account</button>
        </nav>
      </header>

      <main>
        <section className="publicHero">
          <div className="publicHeroCopy">
            <span className="publicEyebrow">INDIA'S IDENTITY & DOCUMENT PLATFORM</span>
            <h1>One secure place for your <em>digital identity.</em></h1>
            <p>Manage identity details, organise documents, share information with control and connect with participating schools and colleges — all through one platform.</p>
            <div className="publicHeroActions"><button type="button" className="publicPrimary" onClick={onRegister}>Get started <span>→</span></button><a className="publicSecondary" href="#find-institution">Find your institution</a><a className="publicSecondary" href="#features">Explore features</a></div>
            <div className="publicTrustLine"><span>✓ Privacy-first sharing</span><span>✓ Role-based access</span><span>✓ Website + app experiences</span></div>
          </div>
          <div className="publicHeroVisual" aria-label="SecureID platform overview">
            <div className="publicVisualOrb">S</div>
            <div className="publicVisualCard visualCardOne"><span>IDENTITY WALLET</span><strong>One profile. Your control.</strong><small>Personal details · Documents · Sharing</small></div>
            <div className="publicVisualCard visualCardTwo"><span>INSTITUTION WORKSPACE</span><strong>Connected campus operations</strong><small>Students · Academics · Services</small></div>
            <div className="publicVisualCard visualCardThree"><span>SECURITY</span><strong>Access with permission</strong><small>Privacy · MFA · Audit trail</small></div>
          </div>
        </section>

        <section className="publicWhy" aria-labelledby="public-why-title">
          <div className="publicWhyIntro"><span className="publicEyebrow">WHY SECUREID</span><h2 id="public-why-title">Less fragmentation. More control.</h2><p>Your important identity information, documents and institution services should work together — without giving every person or service unrestricted access.</p></div>
          <div className="publicWhyGrid">
            <article><span aria-hidden="true">🧩</span><h3>One connected platform</h3><p>Bring identity details, documents and institution experiences into one organised ecosystem.</p></article>
            <article><span aria-hidden="true">🔒</span><h3>You choose what to share</h3><p>Keep personal information private and share only the details needed for a specific purpose.</p></article>
            <article><span aria-hidden="true">🏫</span><h3>Workspaces that fit each role</h3><p>Individuals, parents, students and institution teams see the tools relevant to their authorised access.</p></article>
          </div>
        </section>
        <section className="publicAudience" id="institutions">
          <div><span className="publicEyebrow">BUILT FOR CONNECTED EXPERIENCES</span><h2>One platform, different workspaces.</h2></div>
          <div className="publicAudienceGrid">
            <article><span className="publicAudienceIcon" aria-hidden="true">🪪</span><span>01</span><h3>Individuals & students</h3><p>Manage your identity, documents, scholarship information and secure sharing.</p><button onClick={onRegister}>Explore personal access →</button></article>
            <article><span className="publicAudienceIcon" aria-hidden="true">🏫</span><span>02</span><h3>Schools & colleges</h3><p>Bring admissions, student services, academics and institution operations together.</p><button onClick={onLogin}>Institution sign in →</button></article>
            <article><span className="publicAudienceIcon" aria-hidden="true">👨‍👩‍👧</span><span>03</span><h3>Parents & guardians</h3><p>Access permitted information for linked students through a read-only portal.</p><button onClick={onLogin}>Parent portal access →</button></article>
          </div>
        </section>

        <section className="publicFeatures" id="features">
          <div className="publicSectionHeading"><span className="publicEyebrow">EXPLORE SECUREID</span><h2>See what the platform can do.</h2><p>Every feature is visible here so you can understand it before creating an account. These cards are previews — actions and private records stay behind sign-in and the correct permissions.</p></div>
          {groups.map((group) => <section className="publicFeatureGroup" key={group.id}>
            <div className="publicGroupHeading"><div><span className="publicEyebrow">{group.eyebrow}</span><h2>{group.title}</h2><p>{group.description}</p></div><span className="publicGroupCount">{group.features.length} FEATURES</span></div>
            <div className="publicFeatureGrid">{group.features.map((feature) => <FeatureCard key={feature[0]} feature={feature} onLogin={onLogin} onLearnMore={setSelectedFeature} />)}</div>
          </section>)}
        </section>


        <section className="publicHow" id="how-it-works">
          <div><span className="publicEyebrow">SIMPLE BY DESIGN</span><h2>Explore first. Sign in when you're ready.</h2><p>SecureID lets visitors understand the platform before asking them to create an account. Private information and actions remain protected.</p></div>
          <ol><li><b>01</b><span><strong>Explore publicly</strong><small>Read feature descriptions and understand which workspace fits your needs.</small></span></li><li><b>02</b><span><strong>Sign in or create an account</strong><small>Use your account to enter your personal or institution workspace.</small></span></li><li><b>03</b><span><strong>Access only what you're authorised to use</strong><small>Institution roles, active memberships, MFA and owner permissions continue to apply.</small></span></li></ol>
        </section>

        <section className="publicDirectory" id="find-institution" aria-labelledby="public-directory-title">
          <div className="publicDirectoryHeading"><span className="publicEyebrow">DISCOVER SECUREID INSTITUTIONS</span><h2 id="public-directory-title">Find your institution.</h2><p>Explore schools and colleges that have completed SecureID's institution approval process. Public listings never expose student or staff records.</p></div>
          <div className="publicDirectoryTools">
            <label className="publicDirectorySearch"><span className="sr-only">Search institutions</span><input value={institutionQuery} onChange={event => setInstitutionQuery(event.target.value)} placeholder="Search by institution, city or affiliation" /></label>
            <label className="publicDirectoryFilter"><span className="sr-only">Filter institution type</span><select value={institutionType} onChange={event => setInstitutionType(event.target.value)}><option value="all">All institutions</option><option value="school">Schools</option><option value="college">Colleges</option><option value="university">Universities</option></select></label>
          </div>
          {directoryLoading ? <p className="publicDirectoryMessage" role="status">Loading approved institutions…</p> : directoryError ? <p className="publicDirectoryMessage" role="alert">{directoryError}</p> : visibleInstitutions.length ? <div className="publicDirectoryGrid">{visibleInstitutions.map(item => <article className={`publicInstitutionCard${expandedInstitution === item.id ? " isExpanded" : ""}`} key={item.id}><div className="publicInstitutionMark" aria-hidden="true">{String(item.name || "I").trim().charAt(0).toUpperCase()}</div><div className="publicInstitutionInfo"><span className="publicInstitutionType">{item.institutionType || "Institution"}</span><h3>{item.name}</h3><p>{[item.address, item.affiliation].filter(Boolean).join(" · ") || "Institution details available on request."}</p><span className="publicApprovedLabel"><span aria-hidden="true">✓</span> SecureID approved listing</span><button type="button" className="publicProfileToggle" aria-expanded={expandedInstitution === item.id} onClick={() => setExpandedInstitution(current => current === item.id ? "" : item.id)}>{expandedInstitution === item.id ? "Close profile −" : "View institution profile →"}</button>{expandedInstitution === item.id && <div className="publicInstitutionDetails"><h4>Institution overview</h4><dl><div><dt>Institution type</dt><dd>{item.institutionType || "Not provided"}</dd></div><div><dt>Affiliation</dt><dd>{item.affiliation || "Not provided"}</dd></div><div><dt>Location</dt><dd>{item.address || "Not provided"}</dd></div></dl><p className="publicProfileNote">This listing confirms the institution has completed SecureID’s public listing approval. Course, facility and admission details are shown only when the institution publishes verified information.</p>{item.officialWebsite && <a href={item.officialWebsite} target="_blank" rel="noreferrer">Visit official institution website ↗</a>}<button type="button" className="publicProfileAdmission" onClick={onRegister}>Continue to SecureID admission access →</button></div>}</div></article>)}</div> : <div className="publicDirectoryEmpty"><strong>{institutions.length ? "No matching institutions found." : "No institutions are publicly listed yet."}</strong><p>{institutions.length ? "Try another name, location or institution type." : "Approved institution listings will appear here when institutions complete the approval process."}</p></div>}
          <p className="publicDirectoryFootnote">Only approved public institution details appear here. SecureID does not publish private student, parent, teacher, admission or document data.</p>
        </section>
        <PublicScholarships onRegister={onRegister} />
        <section className="publicTrust" aria-labelledby="public-trust-title">
          <div><span className="publicEyebrow">PRIVACY, SECURITY & TRUST</span><h2 id="public-trust-title">Your information is not public by default.</h2><p>SecureID separates public platform information from private account and institution records. Access depends on sign-in, active membership and assigned permissions.</p></div>
          <ul><li><strong>Private by default</strong><span>Identity profiles, documents and student records are not shown in the public directory.</span></li><li><strong>Permission-based access</strong><span>Institution roles and account security controls determine which actions are available.</span></li><li><strong>Selective sharing</strong><span>Review the information selected for a share and revoke active links when needed.</span></li><li><strong>Clear limits</strong><span>SecureID indicators and website checks do not replace government identity verification or official decisions.</span></li></ul>
        </section>
        <section className="publicFaq" aria-labelledby="public-faq-title">
          <div><span className="publicEyebrow">COMMON QUESTIONS</span><h2 id="public-faq-title">A few things to know.</h2><p>Understand how public discovery and private workspaces fit together.</p></div>
          <div className="publicFaqList">
            <details><summary>Can I explore SecureID without creating an account?</summary><p>Yes. You can review platform features, read how it works and browse approved public institution listings. Sign-in is required for private records and account actions.</p></details>
            <details><summary>Does SecureID make my documents or student details public?</summary><p>No. Personal documents, identity details and student or staff records are private and available only through the relevant authorised workspace or an explicit secure share.</p></details>
            <details><summary>Can any school or college use the institution workspace?</summary><p>Institution access is subject to SecureID's institution onboarding and approval process. Staff access also depends on the institution's role and membership permissions.</p></details>
            <details><summary>Is SecureID a government identity verification service?</summary><p>No. SecureID helps organise identity information and supports controlled sharing. It does not replace Aadhaar, government verification, institutional approval or official scholarship decisions.</p></details>
            <details><summary>Are all features available in both the website and app?</summary><p>Feature availability depends on the workflow. Some tasks are website-focused, some use mobile capabilities such as QR scanning, and shared workflows are available across supported experiences.</p></details>
          </div>
        </section>
        <section className="publicCta"><div><span className="publicEyebrow">YOUR SECUREID JOURNEY STARTS HERE</span><h2>Ready to explore your workspace?</h2><p>Create an account or sign in to continue. Institution and parent access requires the relevant invitation or active link.</p></div><div><button type="button" className="publicPrimary" onClick={onRegister}>Create account →</button><button type="button" className="publicCtaText" onClick={onLogin}>Already have an account? Sign in</button></div></section>
      </main>

      <footer className="publicFooter"><a className="publicBrand" href="/"><span className="publicBrandMark">S</span><span><strong>SecureID</strong><small>Identity & document platform</small></span></a><p>Explore openly. Use securely. Share selectively.</p><div><a href="#features">Features</a><a href="#how-it-works">How it works</a><button type="button" onClick={onLegal}>Privacy & Terms</button></div></footer>
    </div>
  );
}
