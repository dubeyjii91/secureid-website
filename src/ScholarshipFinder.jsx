import { useMemo, useState } from "react";

const PORTALS = [
  {
    id: "bihar-pms",
    title: "Bihar Post-Matric Scholarship",
    shortTitle: "Bihar PMS",
    authority: "Education Department, Government of Bihar",
    scope: "Bihar",
    levels: ["11-12", "undergraduate", "postgraduate", "technical"],
    category: "State post-matric",
    description: "Bihar's post-matric scholarship service. Scheme availability and application routes can differ by social category and academic year.",
    workflow: "Check the current notice for your category, course, institution and academic year. Complete registration and submission on the official Bihar portal; the institution and government authorities handle their verification stages.",
    url: "https://pmsonline.bihar.gov.in/",
    sourceLabel: "Official Bihar PMS portal"
  },
  {
    id: "jharkhand-ekalyan",
    title: "Jharkhand e-Kalyan",
    shortTitle: "e-Kalyan",
    authority: "Department of ST, SC, Minority and Backward Class Welfare, Government of Jharkhand",
    scope: "Jharkhand",
    levels: ["school", "11-12", "undergraduate", "postgraduate", "technical"],
    category: "Pre-matric and post-matric",
    description: "Jharkhand's official scholarship system for eligible domicile students. Scheme rules and dates are published separately for the applicable academic year.",
    workflow: "Check the scheme notice and student instructions, then register and submit on e-Kalyan. Institution verification may be required after student submission.",
    url: "https://ekalyan.cgg.gov.in/",
    sourceLabel: "Official Jharkhand e-Kalyan portal"
  },
  {
    id: "national-nsp",
    title: "National Scholarship Portal",
    shortTitle: "NSP",
    authority: "Government of India · National Scholarship Portal",
    scope: "All India",
    levels: ["school", "11-12", "undergraduate", "postgraduate", "technical"],
    category: "Central and participating state schemes",
    description: "A central discovery and application gateway for schemes published by participating ministries, departments and states. Each scheme has its own eligibility and schedule.",
    workflow: "Find the exact scheme, read its guidelines and OTR requirements, then submit through the official student flow. Institute and authority verification steps vary by scheme.",
    url: "https://scholarships.gov.in/",
    secondaryUrl: "https://scholarships.gov.in/All-Scholarships",
    secondaryLabel: "Browse listed schemes",
    sourceLabel: "Official National Scholarship Portal"
  }
];

const LEVELS = [
  ["all", "Choose later / all levels"],
  ["school", "School · Classes 1–10"],
  ["11-12", "Class 11–12"],
  ["undergraduate", "Undergraduate / Diploma"],
  ["postgraduate", "Postgraduate / Research"],
  ["technical", "Technical / Professional"]
];

const CHECKLIST = [
  { id: "profile", title: "Personal and academic details", note: "Name, date of birth, course, year and institution must match official records." },
  { id: "registration", title: "Portal registration / OTR", note: "Create or retrieve the registration or NSP OTR only where the selected scheme requires it." },
  { id: "domicile", title: "Domicile and category certificates", note: "Check which certificates the exact scheme accepts and their validity." },
  { id: "income", title: "Income certificate", note: "Confirm the income ceiling, issuing authority and certificate validity in the scheme guidelines." },
  { id: "bonafide", title: "Bonafide and fee details", note: "Request these from your school or college if the scheme asks for them." },
  { id: "marksheet", title: "Previous examination marksheet", note: "Use the examination result and academic year specified by the scheme." },
  { id: "photo", title: "Photograph and signature", note: "Prepare files in the exact size and format required by the official portal." },
  { id: "bank", title: "Bank / DBT readiness", note: "Check account and Aadhaar seeding only as required. Never enter bank credentials, PINs or OTPs in SecureID." }
];

export default function ScholarshipFinder() {
  const [domicile, setDomicile] = useState("Bihar");
  const [level, setLevel] = useState("all");
  const [category, setCategory] = useState("unsure");
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState([]);
  const [showChecklist, setShowChecklist] = useState(true);

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return PORTALS.filter((portal) => {
      const domicileMatch = domicile === "all" || portal.scope === "All India" || portal.scope === domicile;
      const levelMatch = level === "all" || portal.levels.includes(level);
      const textMatch = !term || [portal.title, portal.shortTitle, portal.authority, portal.category, portal.description].join(" ").toLowerCase().includes(term);
      return domicileMatch && levelMatch && textMatch;
    });
  }, [domicile, level, query]);

  const readiness = Math.round((checked.length / CHECKLIST.length) * 100);
  const categoryLabel = {
    unsure: "Not selected",
    sc: "SC",
    st: "ST",
    bc: "BC / EBC / OBC",
    minority: "Minority",
    general: "General / other"
  }[category];

  function toggleChecklistItem(id) {
    setChecked((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  function resetFinder() {
    setDomicile("Bihar");
    setLevel("all");
    setCategory("unsure");
    setQuery("");
  }

  return (
    <section className="content scholarshipFinder">
      <div className="scholarshipHero">
        <div className="scholarshipHeroCopy">
          <div className="eyebrow">STUDENT SUPPORT · SCHOLARSHIP ASSISTANT</div>
          <h2>Find the right scheme before you apply.</h2>
          <p>Tell SecureID where you study, your study level and category. We will narrow the official portals to check, explain your preparation steps and keep you from starting on the wrong website.</p>
          <span className="scholarshipTrustLabel">SecureID guides and prepares. Final eligibility and submission stay with the official scheme portal.</span>
        </div>
        <aside className="scholarshipHeroAside">
          <span className="scholarshipAsideIcon">✓</span>
          <strong>One place to get ready</strong>
          <p>Discover relevant government gateways, understand scheme requirements, organize documents and continue on the official website.</p>
          <small>Official links are provided below. Live status must be confirmed on each portal.</small>
        </aside>
      </div>

      <section className="panel scholarshipFilters" aria-labelledby="scholarship-filter-title">
        <div className="scholarshipSectionHead">
          <div>
            <div className="eyebrow">STEP 1 · FIND YOUR ROUTE</div>
            <h2 id="scholarship-filter-title">Scholarship discovery</h2>
            <p className="lead">These answers narrow the portals to check; they are not a government eligibility decision.</p>
          </div>
          <span className="scholarshipResultCount">{matches.length} {matches.length === 1 ? "portal" : "portals"} to check</span>
        </div>
        <div className="scholarshipFilterGrid">
          <label>
            Domicile state
            <select value={domicile} onChange={(event) => setDomicile(event.target.value)}>
              <option value="Bihar">Bihar</option>
              <option value="Jharkhand">Jharkhand</option>
              <option value="Other">Other state</option>
              <option value="all">Show all states / national schemes</option>
            </select>
          </label>
          <label>
            Current study level
            <select value={level} onChange={(event) => setLevel(event.target.value)}>
              {LEVELS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label>
            Social category (for guidance)
            <select value={category} onChange={(event) => setCategory(event.target.value)}>
              <option value="unsure">Not sure / prefer not to say</option>
              <option value="sc">SC</option>
              <option value="st">ST</option>
              <option value="bc">BC / EBC / OBC</option>
              <option value="minority">Minority</option>
              <option value="general">General / other</option>
            </select>
          </label>
          <label className="scholarshipSearchField">
            Search a portal or scheme
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search Bihar PMS, e-Kalyan, NSP…" />
          </label>
        </div>
        <div className="scholarshipFinderActions">
          <button type="button" className="secondary scholarshipReset" onClick={resetFinder}>Reset answers</button>
          <span>Selected category: <strong>{categoryLabel}</strong>. Category-specific rules must be checked in the scheme notice.</span>
        </div>
      </section>

      <section className="scholarshipPortalGrid" aria-label="Recommended official scholarship portals">
        {matches.map((portal) => (
          <article className="panel scholarshipPortalCard" key={portal.id}>
            <div className="scholarshipPortalTopline">
              <span className="scholarshipCategory">{portal.category}</span>
              <span className="scholarshipStatus scholarshipStatus-notice">Check current notice</span>
            </div>
            <div className="eyebrow">{portal.scope === "All India" ? "NATIONAL SCHEME GATEWAY" : portal.scope.toUpperCase() + " STATE PORTAL"}</div>
            <h3>{portal.title}</h3>
            <p className="scholarshipAuthority">{portal.authority}</p>
            <p>{portal.description}</p>
            <div className="scholarshipDeadline">
              <span>Opening / closing dates</span>
              <strong>Check the current scheme notice</strong>
            </div>
            <div className="scholarshipWorkflow">
              <strong>What to do on this portal</strong>
              <p>{portal.workflow}</p>
            </div>
            <div className="scholarshipPortalActions">
              <a className="scholarshipPrimaryLink" href={portal.url} target="_blank" rel="noopener noreferrer">
                Open official portal <span aria-hidden="true">↗</span>
              </a>
              {portal.secondaryUrl && <a className="scholarshipSecondaryLink" href={portal.secondaryUrl} target="_blank" rel="noopener noreferrer">{portal.secondaryLabel}</a>}
            </div>
            <small className="scholarshipSourceNote">{portal.sourceLabel} · Confirm scheme, academic year, eligibility and dates before applying.</small>
          </article>
        ))}
        {matches.length === 0 && (
          <div className="panel scholarshipEmpty">
            <h3>No matching portal in this starter directory</h3>
            <p>This does not mean you are ineligible or that no scholarship exists. Try all states or check your state department's official scholarship directory.</p>
            <button type="button" className="secondary" onClick={resetFinder}>Reset discovery</button>
          </div>
        )}
      </section>

      <section className="panel scholarshipHowItWorks">
        <div className="eyebrow">STEP 2 · UNDERSTAND THE PROCESS</div>
        <h2>How SecureID helps beyond a list of links</h2>
        <div className="scholarshipRoleGrid">
          <article>
            <span className="scholarshipRoleNumber">01</span>
            <h3>Discover</h3>
            <p>Start with domicile and study level to find the relevant official state or national gateway. Check category and course rules in the scheme guidelines.</p>
          </article>
          <article>
            <span className="scholarshipRoleNumber">02</span>
            <h3>Prepare</h3>
            <p>Use your SecureID identity profile and Document Vault to organize details and documents. Review every value yourself before using it on another website.</p>
          </article>
          <article>
            <span className="scholarshipRoleNumber">03</span>
            <h3>Apply and track</h3>
            <p>Submit on the official portal, save its acknowledgement number and return to check the official status. SecureID does not collect your portal password or OTP.</p>
          </article>
        </div>
        <p className="scholarshipLimitNote">A SecureID match is a discovery suggestion, not a confirmed eligibility result. The official scheme guidelines and authority make the final decision.</p>
      </section>

      <section className="panel scholarshipChecklist">
        <div className="scholarshipSectionHead">
          <div>
            <div className="eyebrow">STEP 3 · GET APPLICATION-READY</div>
            <h2>Document readiness checklist</h2>
            <p className="lead">Tick items as you prepare them. This checklist stays only in this open page and is not submitted anywhere.</p>
          </div>
          <button type="button" className="secondary" onClick={() => setShowChecklist((value) => !value)}>{showChecklist ? "Hide checklist" : "Show checklist"}</button>
        </div>
        <div className="scholarshipReadiness">
          <div><strong>{checked.length} of {CHECKLIST.length} ready</strong><span>{readiness}% prepared</span></div>
          <div className="scholarshipProgress" role="progressbar" aria-valuenow={readiness} aria-valuemin="0" aria-valuemax="100" aria-label="Document checklist readiness"><span style={{ width: readiness + "%" }} /></div>
        </div>
        {showChecklist && (
          <div className="scholarshipChecklistGrid">
            {CHECKLIST.map((item) => (
              <label className={checked.includes(item.id) ? "scholarshipChecklistItem isReady" : "scholarshipChecklistItem"} key={item.id}>
                <input type="checkbox" checked={checked.includes(item.id)} onChange={() => toggleChecklistItem(item.id)} />
                <span><strong>{item.title}</strong><small>{item.note}</small></span>
              </label>
            ))}
          </div>
        )}
        <div className="scholarshipChecklistActions">
          <button type="button" className="secondary scholarshipVaultLink" onClick={() => window.dispatchEvent(new CustomEvent("secureid:navigate", { detail: "documents" }))}>Open Document Vault</button>
          <button type="button" className="secondary" onClick={() => setChecked([])} disabled={checked.length === 0}>Clear checklist</button>
          <span>Never share documents unless the official scheme or a trusted institution requires them.</span>
        </div>
      </section>

      <section className="panel scholarshipPartnerNote">
        <div className="eyebrow">STEP 4 · OTHER OPPORTUNITIES</div>
        <h2>Institution and private scholarships</h2>
        <p>Schools, colleges, verified trusts, NGOs and companies can publish their own funded scholarships on SecureID after a real partnership is established. These are separate from government schemes and can be applied for inside the institution workspace.</p>
        <p className="scholarshipLimitNote">Do not pay an agent or share OTPs to get a scholarship. SecureID never guarantees selection, award or payment.</p>
      </section>
    </section>
  );
}
