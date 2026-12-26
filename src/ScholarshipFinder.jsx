import { useEffect, useMemo, useState } from "react";

const PORTALS = [
  {
    id: "bihar-pms-bcebc",
    title: "Bihar Post-Matric Scholarship · BC / EBC",
    shortTitle: "Bihar PMS BC/EBC",
    authority: "Education Department, Government of Bihar",
    scope: "Bihar",
    levels: ["11-12", "undergraduate", "postgraduate", "technical"],
    category: "State post-matric · BC / EBC",
    status: "closed",
    statusLabel: "2026–27 window closed",
    deadline: "30 November 2026 (published reopening notice)",
    description: "Bihar's post-matric route for eligible BC/EBC students. The published 2026–27 reopening notice listed applications through 30 November 2026; check for a newer notice before planning a fresh application.",
    workflow: "Use the BC/EBC student portal and read the latest Education Department notice. Institution registration and course mapping affect which courses students can select.",
    url: "https://pmsonline.bihar.gov.in/2026-27/pms/pms_online/Default.aspx",
    sourceLabel: "Official Bihar BC/EBC PMS portal",
    sourceUrl: "https://pmsonline.bihar.gov.in/"
  },
  {
    id: "bihar-pms-scst",
    title: "Bihar Post-Matric Scholarship · SC / ST",
    shortTitle: "Bihar PMS SC/ST",
    authority: "Education Department, Government of Bihar",
    scope: "Bihar",
    levels: ["11-12", "undergraduate", "postgraduate", "technical"],
    category: "State post-matric · SC / ST",
    status: "closed",
    statusLabel: "2026–27 window closed",
    deadline: "30 November 2026 (published reopening notice)",
    description: "Bihar's separate SC/ST post-matric student portal. The published 2026–27 reopening notice listed applications through 30 November 2026; verify any subsequent extension or new notice.",
    workflow: "Use the SC/ST student portal and read the latest Education Department notice. The institution verifies the application before district and state processing.",
    url: "https://scstpmsonline.bihar.gov.in/2026-27/pms/pms_online/",
    sourceLabel: "Official Bihar SC/ST PMS portal",
    sourceUrl: "https://scstpmsonline.bihar.gov.in/"
  },
  {
    id: "jharkhand-ekalyan",
    title: "Jharkhand e-Kalyan",
    shortTitle: "e-Kalyan",
    authority: "Department of ST, SC, Minority and Backward Class Welfare, Government of Jharkhand",
    scope: "Jharkhand",
    levels: ["school", "11-12", "undergraduate", "postgraduate", "technical"],
    category: "Pre-matric and post-matric",
    status: "verify",
    statusLabel: "Check live portal status",
    deadline: "No reliable closing date confirmed",
    description: "Jharkhand's official scholarship system for eligible domicile students. The portal has announced 2026–27 pre-matric and post-matric registrations, but confirm that the relevant application window is still open.",
    workflow: "Use the portal's Check Eligibility step, read the scheme-specific instructions, then register and submit on e-Kalyan. Institution verification may be required after student submission.",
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
    status: "verify",
    statusLabel: "Some 2026–27 schemes open",
    deadline: "Scheme-specific · see live list",
    description: "A central discovery and application gateway for schemes published by participating ministries, departments and states. NSP's 2026–27 list shows different deadlines by scheme; some fresh applications are listed through 31 December 2026.",
    workflow: "Use the live scheme list to find the exact scheme, read its guidelines and OTR requirements, then submit through the official student flow. Institute and authority verification steps vary by scheme.",
    url: "https://scholarships.gov.in/Students",
    secondaryUrl: "https://scholarships.gov.in/All-Scholarships",
    secondaryLabel: "Browse 2026–27 schemes",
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

const NATIONAL_SCHEMES = [
  {
    id: "pm-usp-csss",
    title: "PM-USP Central Sector Scheme of Scholarship for College and University Students",
    audience: "College / university · merit-based",
    levels: ["undergraduate"],
    categories: ["all"],
    deadline: "31 December 2026",
    status: "Fresh applications listed open",
    rule: "Merit-based. Check the official guidelines for qualifying examination, merit position, family-income ceiling, course and renewal conditions.",
    source: "NSP scheme listing and student announcements · November 2026",
    sourceUrl: "https://www.education.gov.in/sites/upload_files/mhrd/files/upload_document/PM_USP_CSSS_guidelines_updated.pdf"
  },
  {
    id: "pm-yasasvi-school",
    title: "PM YASASVI · Top Class Education in Schools",
    audience: "School · OBC / EBC / DNT",
    levels: ["school", "11-12"],
    categories: ["bc", "dnt"],
    deadline: "Check live NSP notice · state-specific",
    status: "Fresh applications listed open · state exclusions apply",
    rule: "For OBC, EBC and DNT students in Classes 9–12 at a school on the current Top Class Schools list, with annual family income not above ₹2.5 lakh. Merit and available slots apply. NSP currently excludes fresh applications from Rajasthan, Keralam and Karnataka; confirm the latest notice.",
    source: "NSP 2026–27 live announcement and official PM YASASVI scheme guidance",
    sourceUrl: "https://devmosje.negd.in/schemes-and-services/pm-young-achievers-scholarship-award-scheme-for-vibrant-india-for-obcs-and-others-pm-yasasvi/"
  },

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

function SponsoredScholarshipPlacement() {
  const [campaigns, setCampaigns] = useState([]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/sponsorships/placements/scholarships_info", { credentials: "omit", signal: controller.signal })
      .then(response => response.ok ? response.json() : { campaigns: [] })
      .then(result => setCampaigns(Array.isArray(result.campaigns) ? result.campaigns.slice(0, 3) : []))
      .catch(() => {});
    return () => controller.abort();
  }, []);
  if (!campaigns.length) return null;
  return <aside className="panel scholarshipPartnerNote" aria-label="Sponsored scholarship information">
    <div className="eyebrow">SPONSORED</div>
    <h2>Partner information</h2>
    {campaigns.map(campaign => <article key={campaign.id}>
      <strong>{campaign.label || "Sponsored"} · {campaign.sponsorName}</strong>
      <h3>{campaign.campaignName}</h3>
      <p>{campaign.text}</p>
      <a href={campaign.destinationUrl} target="_blank" rel="noopener noreferrer">Learn more ↗</a>
    </article>)}
  </aside>;
}

function numericThresholdStatus(rawValue, threshold, predicate) {
  if (rawValue === "") return "unknown";
  const value = Number(rawValue);
  if (!Number.isFinite(value) || value < 0) return "unknown";
  return predicate(value, threshold) ? "yes" : "no";
}

function evaluatePmUsp(profile) {
  const checks = [
    ["studyLevel", ["undergraduate", "technical"].includes(profile.studyLevel) ? "yes" : ["all", ""].includes(profile.studyLevel) ? "unknown" : "no", "Currently pursuing an eligible undergraduate degree"],
    ["classXiiPercentile", numericThresholdStatus(profile.classXiiPercentile, 80, (value, threshold) => value > threshold), "Above the 80th percentile in the relevant Class XII board stream"],
    ["annualIncome", numericThresholdStatus(profile.annualIncome, 450000, (value, threshold) => value <= threshold), "Annual family income not more than ₹4.5 lakh"],
    ["regularCourse", profile.regularCourse, "Studying in a regular (not distance/correspondence) course"],
    ["diploma", profile.diploma === "yes" ? "no" : profile.diploma === "no" ? "yes" : "unknown", "Not enrolled in a diploma course"],
    ["gapAfter12", profile.gapAfter12 === "yes" ? "no" : profile.gapAfter12 === "no" ? "yes" : "unknown", "No drop year after Class XII"],
    ["otherScholarship", profile.otherScholarship === "yes" ? "no" : profile.otherScholarship === "no" ? "yes" : "unknown", "Not receiving another scholarship or fee reimbursement"]
  ];
  return summarizeEligibility(checks);
}

function evaluateYasasvi(profile) {
  const checks = [
    ["class", ["9", "10", "11", "12"].includes(profile.currentClass) ? "yes" : profile.currentClass ? "no" : "unknown", "Studying in Class 9, 10, 11 or 12"],
    ["category", ["bc", "dnt"].includes(profile.category) ? "yes" : profile.category === "unsure" ? "unknown" : "no", "Belongs to OBC, EBC or DNT category"],
    ["annualIncome", numericThresholdStatus(profile.annualIncome, 250000, (value, threshold) => value < threshold), "Annual family income below ₹2.5 lakh"],
    ["topClassSchool", profile.topClassSchool, "School appears on the current official Top Class Schools list"]
  ];
  return summarizeEligibility(checks, true);
}

function summarizeEligibility(checks, meritBased = false) {
  const failed = checks.filter(([, status]) => status === "no");
  const unknown = checks.filter(([, status]) => status === "unknown");
  const passed = checks.filter(([, status]) => status === "yes");
  const status = failed.length ? "not-match" : unknown.length ? "verify" : "possible";
  return {
    status,
    heading: status === "not-match" ? "At least one stated condition is not met" : status === "possible" ? "Stated basic conditions appear to match" : "More information or official verification needed",
    detail: status === "not-match"
      ? "Review the unmet condition below. This is not a government rejection."
      : status === "possible"
        ? (meritBased ? "A match does not guarantee a slot or award. Merit ranking and official school/institute verification still apply." : "A match does not guarantee selection. The scheme authority verifies the application and available slots.")
        : "Complete the missing checks or confirm them with the official guidelines before applying.",
    passed: passed.map(([, , label]) => label),
    failed: failed.map(([, , label]) => label),
    unknown: unknown.map(([, , label]) => label)
  };
}

export default function ScholarshipFinder() {
  const [domicile, setDomicile] = useState("Bihar");
  const [level, setLevel] = useState("all");
  const [category, setCategory] = useState("unsure");
  const [eligibilityProfile, setEligibilityProfile] = useState({
    annualIncome: "", classXiiPercentile: "", currentClass: "", studyLevel: "",
    regularCourse: "unknown", diploma: "unknown", gapAfter12: "unknown",
    otherScholarship: "unknown", topClassSchool: "unknown", category: "unsure"
  });
  const [query, setQuery] = useState("");
  const [checked, setChecked] = useState([]);
  const [showChecklist, setShowChecklist] = useState(true);
  const [trackerApplications, setTrackerApplications] = useState([]);
  const [trackerLoading, setTrackerLoading] = useState(true);
  const [trackerSaving, setTrackerSaving] = useState(false);
  const [trackerConsent, setTrackerConsent] = useState(false);
  const [trackerError, setTrackerError] = useState("");
  const [trackerNotice, setTrackerNotice] = useState("");
  const [trackerForm, setTrackerForm] = useState({
    scheme: "", portalUrl: "", academicYear: "2026-2027",
    applicationReference: "", submittedAt: "", status: "submitted", notes: ""
  });

  useEffect(() => {
    let active = true;
    fetch("/api/scholarships/applications", { credentials: "same-origin" })
      .then(async response => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(payload.message || (response.status === 401 || response.status === 403 ? "Sign in and complete MFA to use your private tracker." : "Could not load saved applications."));
        if (active) setTrackerApplications(payload.applications || []);
      })
      .catch(error => { if (active) setTrackerError(error.message); })
      .finally(() => { if (active) setTrackerLoading(false); });
    return () => { active = false; };
  }, []);

  async function saveScholarshipApplication(event) {
    event.preventDefault();
    setTrackerSaving(true); setTrackerError(""); setTrackerNotice("");
    try {
      const response = await fetch("/api/scholarships/applications", {
        method: "POST", credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...trackerForm, consent: trackerConsent })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not save this application.");
      setTrackerApplications(current => [payload.application, ...current]);
      setTrackerForm({ scheme: "", portalUrl: "", academicYear: "2026-2027", applicationReference: "", submittedAt: "", status: "submitted", notes: "" });
      setTrackerConsent(false);
      setTrackerNotice("Application record saved. Its status is reported by you, not synced with the government portal.");
    } catch (error) { setTrackerError(error.message); }
    finally { setTrackerSaving(false); }
  }

  async function updateScholarshipStatus(applicationId, status) {
    setTrackerError(""); setTrackerNotice("");
    try {
      const response = await fetch("/api/scholarships/applications/" + encodeURIComponent(applicationId), {
        method: "PATCH", credentials: "same-origin",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status })
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.message || "Could not update the application status.");
      setTrackerApplications(current => current.map(item => item.id === applicationId ? { ...item, ...payload.application } : item));
      setTrackerNotice("Status updated as reported by you.");
    } catch (error) { setTrackerError(error.message); }
  }

  const trackerStatusLabels = {
    draft: "Draft", submitted: "Submitted", under_review: "Under review",
    correction_required: "Correction required", approved: "Approved",
    rejected: "Rejected", disbursed: "Disbursed", withdrawn: "Withdrawn"
  };

  const matches = useMemo(() => {
    const term = query.trim().toLowerCase();
    return PORTALS.filter((portal) => {
      const domicileMatch = domicile === "all" || portal.scope === "All India" || portal.scope === domicile;
      const levelMatch = level === "all" || portal.levels.includes(level);
      const textMatch = !term || [portal.title, portal.shortTitle, portal.authority, portal.category, portal.description].join(" ").toLowerCase().includes(term);
      return domicileMatch && levelMatch && textMatch;
    });
  }, [domicile, level, query]);

  const schemeMatches = useMemo(() => NATIONAL_SCHEMES.filter((scheme) => {
    const levelMatch = level === "all" || scheme.levels.includes(level);
    const categoryMatch = category === "unsure" || scheme.categories.includes("all") || scheme.categories.includes(category);
    return levelMatch && categoryMatch;
  }), [level, category]);

  const readiness = Math.round((checked.length / CHECKLIST.length) * 100);
  const pmUspResult = evaluatePmUsp({ ...eligibilityProfile, studyLevel: level });
  const yasasviResult = evaluateYasasvi({ ...eligibilityProfile, category });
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
          <p>Choose your domicile and study level to narrow the official portals. Category is optional context for the scheme-guideline checks; it does not determine eligibility here.</p>
          <span className="scholarshipTrustLabel">SecureID guides and prepares. Final eligibility and submission stay with the official scheme portal.</span>
        </div>
        <aside className="scholarshipHeroAside">
          <span className="scholarshipAsideIcon">✓</span>
          <strong>One place to get ready</strong>
          <p>Discover relevant government gateways, understand scheme requirements, organize documents and continue on the official website.</p>
          <small>Official links are provided below. Live status must be confirmed on each portal.</small>
        </aside>
      </div>

      <SponsoredScholarshipPlacement />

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
              <option value="bc">BC / EBC / OBC</option>\n              <option value="dnt">DNT</option>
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
              <span className={"scholarshipStatus " + (portal.status === "closed" ? "scholarshipStatus-closed" : "scholarshipStatus-notice")}>{portal.statusLabel || "Check current notice"}</span>
            </div>
            <div className="eyebrow">{portal.scope === "All India" ? "NATIONAL SCHEME GATEWAY" : portal.scope.toUpperCase() + " STATE PORTAL"}</div>
            <h3>{portal.title}</h3>
            <p className="scholarshipAuthority">{portal.authority}</p>
            <p>{portal.description}</p>
            <div className="scholarshipDeadline">
              <span>Application window</span>
              <strong>{portal.deadline || "Check the current scheme notice"}</strong>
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
            <small className="scholarshipSourceNote">{portal.sourceLabel} · Confirm scheme, academic year, eligibility and dates before applying. {portal.sourceUrl ? <a href={portal.sourceUrl} target="_blank" rel="noopener noreferrer">Portal home</a> : null}</small>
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

      <section className="panel scholarshipSchemeMatches">
        <div className="scholarshipSectionHead">
          <div>
            <div className="eyebrow">STEP 2 · SCHEME-LEVEL DISCOVERY</div>
            <h2>National schemes to review</h2>
            <p className="lead">Suggestions are filtered by study level and category context. They are not an eligibility decision; confirm every condition in the official scheme guidelines.</p>
          </div>
          <span className="scholarshipResultCount">{schemeMatches.length} scheme suggestions</span>
        </div>
        <div className="scholarshipSchemeGrid">
          {schemeMatches.map((scheme) => (
            <article className="scholarshipSchemeCard" key={scheme.id}>
              <div className="scholarshipPortalTopline">
                <span className="scholarshipCategory">{scheme.audience}</span>
                <span className="scholarshipStatus scholarshipStatus-open">{scheme.status}</span>
              </div>
              <h3>{scheme.title}</h3>
              <div className="scholarshipDeadline"><span>Student application deadline</span><strong>{scheme.deadline}</strong></div>
              <p>{scheme.rule}</p>
              <small className="scholarshipSourceNote">{scheme.source}</small>
              <a className="scholarshipSecondaryLink" href="https://scholarships.gov.in/All-Scholarships" target="_blank" rel="noopener noreferrer">Read official scheme details ↗</a>
            </article>
          ))}
          {schemeMatches.length === 0 && <p>No suggestion matches these filters. This does not mean you are ineligible; review the full official list.</p>}
        </div>
      </section>

      <section className="panel scholarshipEligibility">
        <div className="scholarshipSectionHead">
          <div>
            <div className="eyebrow">STEP 2 · RULE-BASED PRE-CHECK</div>
            <h2>Check basic scheme conditions</h2>
            <p className="lead">Optional answers are evaluated against published rule summaries. SecureID does not verify certificates, board percentile, school lists or government records.</p>
          </div>
        </div>
        <div className="scholarshipEligibilityForm">
          <label>Annual family income (₹)
            <input type="number" min="0" value={eligibilityProfile.annualIncome} onChange={e => setEligibilityProfile(p => ({ ...p, annualIncome: e.target.value }))} placeholder="Enter annual amount" />
          </label>
          <label>Class XII board percentile
            <input type="number" min="0" max="100" value={eligibilityProfile.classXiiPercentile} onChange={e => setEligibilityProfile(p => ({ ...p, classXiiPercentile: e.target.value }))} placeholder="Required for PM-USP" />
            <small>Enter percentile rank, not percentage marks.</small>
          </label>
          <label>Current class (PM YASASVI school scheme)
            <select value={eligibilityProfile.currentClass} onChange={e => setEligibilityProfile(p => ({ ...p, currentClass: e.target.value }))}>
              <option value="">Not provided</option><option value="9">Class 9</option><option value="10">Class 10</option><option value="11">Class 11</option><option value="12">Class 12</option><option value="other">Other</option>
            </select>
          </label>
          <label>Regular course (PM-USP)
            <select value={eligibilityProfile.regularCourse} onChange={e => setEligibilityProfile(p => ({ ...p, regularCourse: e.target.value }))}>
              <option value="unknown">Not provided</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
          <label>Diploma course (PM-USP)
            <select value={eligibilityProfile.diploma} onChange={e => setEligibilityProfile(p => ({ ...p, diploma: e.target.value }))}>
              <option value="unknown">Not provided</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
          <label>Drop year after Class XII (PM-USP)
            <select value={eligibilityProfile.gapAfter12} onChange={e => setEligibilityProfile(p => ({ ...p, gapAfter12: e.target.value }))}>
              <option value="unknown">Not provided</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
          <label>Receiving another scholarship / fee reimbursement (PM-USP)
            <select value={eligibilityProfile.otherScholarship} onChange={e => setEligibilityProfile(p => ({ ...p, otherScholarship: e.target.value }))}>
              <option value="unknown">Not provided</option><option value="yes">Yes</option><option value="no">No</option>
            </select>
          </label>
          <label>School on current PM YASASVI Top Class list?
            <select value={eligibilityProfile.topClassSchool} onChange={e => setEligibilityProfile(p => ({ ...p, topClassSchool: e.target.value }))}>
              <option value="unknown">Not verified</option><option value="yes">Yes, verified on official list</option><option value="no">No</option>
            </select>
          </label>
        </div>
        <div className="scholarshipEligibilityResults">
          <article className="scholarshipEligibilityResult">
            <h3>PM-USP · College / University</h3>
            <strong className={"scholarshipEligibilityStatus " + pmUspResult.status}>{pmUspResult.heading}</strong>
            <p>{pmUspResult.detail}</p>
            {pmUspResult.failed.length > 0 && <p><b>Review:</b> {pmUspResult.failed.join("; ")}</p>}
            {pmUspResult.unknown.length > 0 && <p><b>Still to check:</b> {pmUspResult.unknown.join("; ")}</p>}
            <small>Rule basis: official PM-USP CSSS guidelines. <a href="https://www.education.gov.in/sites/upload_files/mhrd/files/upload_document/PM_USP_CSSS_guidelines_updated.pdf" target="_blank" rel="noopener noreferrer">Read guidelines</a></small>
          </article>
          <article className="scholarshipEligibilityResult">
            <h3>PM YASASVI · Top Class Schools</h3>
            <strong className={"scholarshipEligibilityStatus " + yasasviResult.status}>{yasasviResult.heading}</strong>
            <p>{yasasviResult.detail}</p>
            {yasasviResult.failed.length > 0 && <p><b>Review:</b> {yasasviResult.failed.join("; ")}</p>}
            {yasasviResult.unknown.length > 0 && <p><b>Still to check:</b> {yasasviResult.unknown.join("; ")}</p>}
            <small>Rule basis: official PM YASASVI scheme guidance. <a href="https://devmosje.negd.in/schemes-and-services/pm-young-achievers-scholarship-award-scheme-for-vibrant-india-for-obcs-and-others-pm-yasasvi/" target="_blank" rel="noopener noreferrer">Read scheme details</a></small>
          </article>
        </div>
        <p className="scholarshipLimitNote">This pre-check runs only in this page session. It does not save income or academic answers, access government databases, verify documents or submit an application. Final eligibility is decided by the scheme authority.</p>
      </section>

      <section className="panel scholarshipHowItWorks">
        <div className="eyebrow">STEP 3 · UNDERSTAND THE PROCESS</div>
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
            <div className="eyebrow">STEP 4 · GET APPLICATION-READY</div>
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

      <section className="panel scholarshipTracker" aria-labelledby="scholarship-tracker-title">
        <div className="scholarshipSectionHead">
          <div>
            <div className="eyebrow">STEP 5 · YOUR PRIVATE RECORD</div>
            <h2 id="scholarship-tracker-title">Scholarship application tracker</h2>
            <p className="lead">Save the acknowledgement and follow-up details after submitting on the official portal. Every status is self-reported by you.</p>
          </div>
          <span className="scholarshipResultCount">{trackerApplications.length} saved records</span>
        </div>
        {trackerError && <p className="scholarshipTrackerMessage isError" role="alert">{trackerError}</p>}
        {trackerNotice && <p className="scholarshipTrackerMessage" role="status">{trackerNotice}</p>}
        <form className="scholarshipTrackerForm" onSubmit={saveScholarshipApplication}>
          <label>Scheme / scholarship name
            <input required maxLength="160" value={trackerForm.scheme} onChange={e => setTrackerForm(p => ({ ...p, scheme: e.target.value }))} placeholder="e.g. PM-USP CSSS" />
          </label>
          <label>Official portal HTTPS link
            <input type="url" maxLength="500" value={trackerForm.portalUrl} onChange={e => setTrackerForm(p => ({ ...p, portalUrl: e.target.value }))} placeholder="https://…" />
          </label>
          <label>Academic year
            <input required maxLength="32" value={trackerForm.academicYear} onChange={e => setTrackerForm(p => ({ ...p, academicYear: e.target.value }))} />
          </label>
          <label>Application / acknowledgement number
            <input maxLength="120" value={trackerForm.applicationReference} onChange={e => setTrackerForm(p => ({ ...p, applicationReference: e.target.value }))} placeholder="Optional · encrypted when saved" />
          </label>
          <label>Date submitted
            <input type="date" value={trackerForm.submittedAt} onChange={e => setTrackerForm(p => ({ ...p, submittedAt: e.target.value }))} />
          </label>
          <label>Status (your report)
            <select value={trackerForm.status} onChange={e => setTrackerForm(p => ({ ...p, status: e.target.value }))}>
              {Object.entries(trackerStatusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="scholarshipTrackerNotes">Notes (optional)
            <textarea maxLength="500" rows="2" value={trackerForm.notes} onChange={e => setTrackerForm(p => ({ ...p, notes: e.target.value }))} placeholder="Next follow-up date or reminder details" />
          </label>
          <label className="scholarshipTrackerConsent">
            <input type="checkbox" checked={trackerConsent} onChange={e => setTrackerConsent(e.target.checked)} />
            <span>I agree to save these details in my SecureID account. The acknowledgement number and notes are encrypted at rest. I will not enter portal passwords, OTPs, Aadhaar numbers, bank details or PINs.</span>
          </label>
          <button type="submit" disabled={trackerSaving || !trackerConsent}>{trackerSaving ? "Saving…" : "Save application record"}</button>
        </form>
        <div className="scholarshipTrackerList">
          {trackerLoading && <p>Loading your saved applications…</p>}
          {!trackerLoading && trackerApplications.length === 0 && <p>No application records saved yet. Add one after submitting on an official portal.</p>}
          {trackerApplications.map(application => (
            <article className="scholarshipTrackerItem" key={application.id}>
              <div className="scholarshipTrackerItemHead">
                <div><h3>{application.scheme}</h3><p>{application.academicYear}{application.submittedAt ? " · Submitted " + application.submittedAt : ""}</p></div>
                <span className={"scholarshipTrackerStatus status-" + application.status}>{trackerStatusLabels[application.status] || application.status}</span>
              </div>
              {application.applicationReference && <p><strong>Acknowledgement:</strong> <code>{application.applicationReference}</code></p>}
              {application.portalUrl && <a href={application.portalUrl} target="_blank" rel="noopener noreferrer">Open official portal ↗</a>}
              {application.notes && <p>{application.notes}</p>}
              <label>Update your reported status
                <select value={application.status} onChange={e => updateScholarshipStatus(application.id,e.target.value)}>
                  {Object.entries(trackerStatusLabels).map(([value,label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              </label>
              <small>Last saved {application.updated_at || application.updatedAt || ""} · Reported by you, not verified or synced by SecureID.</small>
            </article>
          ))}
        </div>
        <p className="scholarshipLimitNote">SecureID does not log in to government portals, submit applications, read live portal status or verify awards. Never store passwords, OTPs, Aadhaar numbers, bank details or PINs here. You can remove a record by changing its status to Withdrawn.</p>
      </section>

      <section className="panel scholarshipPartnerNote">
        <div className="eyebrow">STEP 5 · OTHER OPPORTUNITIES</div>
        <h2>Institution and private scholarships</h2>
        <p>Schools, colleges, verified trusts, NGOs and companies can publish their own funded scholarships on SecureID after a real partnership is established. These are separate from government schemes and can be applied for inside the institution workspace.</p>
        <p className="scholarshipLimitNote">Do not pay an agent or share OTPs to get a scholarship. SecureID never guarantees selection, award or payment.</p>
      </section>
    </section>
  );
}
