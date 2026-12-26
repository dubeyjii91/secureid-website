import { useEffect, useState } from "react";
import api from "./api.js";

const money = paise => new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 2 }).format(Number(paise || 0) / 100);
const date = value => value ? new Date(value).toLocaleString() : "—";

export default function MonetizationPanel() {
  const [overview, setOverview] = useState(null);
  const [entries, setEntries] = useState([]);
  const [sponsorships, setSponsorships] = useState([]);
  const [institutions, setInstitutions] = useState([]);
  const [plans, setPlans] = useState([]);
  const [subscriptions, setSubscriptions] = useState([]);
  const [assessments, setAssessments] = useState([]);
  const [quotaDrafts, setQuotaDrafts] = useState({});
  const [feeInstitutionId, setFeeInstitutionId] = useState("");
  const [feeAmount, setFeeAmount] = useState("");
  const [feeTermsReference, setFeeTermsReference] = useState("");
  const [category, setCategory] = useState("institution_subscription");
  const [amount, setAmount] = useState("");
  const [institutionId, setInstitutionId] = useState("");
  const [reference, setReference] = useState("");
  const [description, setDescription] = useState("");
  const [sponsorName, setSponsorName] = useState("");
  const [campaignName, setCampaignName] = useState("");
  const [placementKey, setPlacementKey] = useState("public_home");
  const [creativeText, setCreativeText] = useState("");
  const [destinationUrl, setDestinationUrl] = useState("");
  const [campaignStartsAt, setCampaignStartsAt] = useState("");
  const [campaignEndsAt, setCampaignEndsAt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    setError("");
    try {
      const [summary, ledger, sponsorData, directory, planData, subscriptionData, feeData] = await Promise.all([
        api("/api/admin/monetization/overview", { cache: "no-store" }),
        api("/api/admin/monetization/entries", { cache: "no-store" }),
        api("/api/admin/monetization/sponsorships", { cache: "no-store" }),
        api("/api/admin/institutions", { cache: "no-store" }),
        api("/api/admin/monetization/plans", { cache: "no-store" }),
        api("/api/admin/monetization/subscriptions", { cache: "no-store" }),
        api("/api/admin/monetization/admission-fee-assessments", { cache: "no-store" })
      ]);
      setOverview(summary);
      setEntries(ledger.entries || []);
      setSponsorships(sponsorData.sponsorships || []);
      setInstitutions(directory.institutions || []);
      setPlans(planData.plans || []);
      setSubscriptions(subscriptionData.subscriptions || []);
      setAssessments(feeData.assessments || []);
      setQuotaDrafts(current => Object.keys(current).length ? current : Object.fromEntries((planData.plans || []).map(plan => [plan.planKey, plan.storageQuotaBytes ? (Number(plan.storageQuotaBytes) / (1024 ** 3)).toString() : ""])));
      if (!feeInstitutionId && (directory.institutions || []).length) setFeeInstitutionId(directory.institutions[0].id);
    } catch (err) { setError(err.message || "Revenue dashboard could not be loaded."); }
  }

  useEffect(() => { load(); }, []);

  async function saveStorageQuota(plan) {
    setBusy(true); setError(""); setNotice("");
    try {
      const raw = String(quotaDrafts[plan.planKey] ?? "").trim();
      const quotaBytes = raw === "" ? null : Math.round(Number(raw) * (1024 ** 3));
      if (quotaBytes !== null && (!Number.isSafeInteger(quotaBytes) || quotaBytes < 1048576)) throw new Error("Enter at least 0.001 GB, or leave blank to keep the quota unconfigured.");
      await api("/api/admin/monetization/plans/" + encodeURIComponent(plan.planKey) + "/storage-quota", { method: "PUT", body: JSON.stringify({ quotaBytes }) });
      setNotice(quotaBytes === null ? plan.displayName + " storage quota is not configured; existing uploads remain unaffected." : plan.displayName + " institution storage quota saved. The limit is enforced across active members of a single-institution account.");
      await load();
    } catch (err) { setError(err.message || "Storage quota could not be saved."); }
    finally { setBusy(false); }
  }

  async function saveAdmissionFeeTerms(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      const rupees = Number(feeAmount);
      if (!feeInstitutionId || !Number.isFinite(rupees) || rupees <= 0 || rupees > 1000000000 || !feeTermsReference.trim()) throw new Error("Choose an institution, enter a valid amount and provide the agreement reference.");
      const result = await api("/api/admin/monetization/institutions/" + encodeURIComponent(feeInstitutionId) + "/admission-fee-terms", {
        method: "PUT",
        body: JSON.stringify({ amountPaise: Math.round(rupees * 100), termsReference: feeTermsReference.trim(), agreed: true })
      });
      setNotice("Institution-paid admission fee terms saved. " + result.assessmentsUpdated + " awaiting assessments moved to pending. No payment was collected.");
      await load();
    } catch (err) { setError(err.message || "Admission fee terms could not be saved."); }
    finally { setBusy(false); }
  }

  async function updateAdmissionAssessment(item, status) {
    if (busy || item.status !== "pending") return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/admin/monetization/admission-fee-assessments/" + encodeURIComponent(item.id), {
        method: "PATCH", body: JSON.stringify({ status })
      });
      setNotice(status === "paid"
        ? "Institution fee assessment marked as manually received. No payment gateway was used."
        : "Institution fee assessment voided. No student charge or payment was created.");
      await load();
    } catch (err) { setError(err.message || "Admission fee assessment could not be updated."); }
    finally { setBusy(false); }
  }

  async function createEntry(event) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const rupees = Number(amount);
      if (!Number.isFinite(rupees) || rupees <= 0 || rupees > 1000000000) throw new Error("Enter a valid amount in rupees.");
      await api("/api/admin/monetization/entries", {
        method: "POST",
        body: JSON.stringify({
          category, amountPaise: Math.round(rupees * 100), institutionId: institutionId || null,
          reference, description, status: "pending", idempotencyKey: crypto.randomUUID()
        })
      });
      setAmount(""); setReference(""); setDescription("");
      setNotice("Pending ledger entry recorded. No payment was collected.");
      await load();
    } catch (err) { setError(err.message || "Ledger entry could not be saved."); }
    finally { setBusy(false); }
  }

  async function updateEntry(entry, status) {
    if (busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/admin/monetization/entries/" + encodeURIComponent(entry.id), { method: "PATCH", body: JSON.stringify({ status }) });
      setNotice(status === "paid" ? "Entry marked as received. This is a manual record, not gateway confirmation." : "Pending entry voided.");
      await load();
    } catch (err) { setError(err.message || "Ledger entry could not be updated."); }
    finally { setBusy(false); }
  }

  async function createSponsorship(event) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/admin/monetization/sponsorships", {
        method: "POST",
        body: JSON.stringify({ sponsorName, campaignName, placementLabel: "Sponsored", placementKey, creativeText, destinationUrl, startsAt: campaignStartsAt ? new Date(campaignStartsAt).toISOString() : null, endsAt: campaignEndsAt ? new Date(campaignEndsAt).toISOString() : null, status: "draft" })
      });
      setSponsorName(""); setCampaignName(""); setCreativeText(""); setDestinationUrl(""); setCampaignStartsAt(""); setCampaignEndsAt("");
      setNotice("Sponsorship saved as draft. It will only be delivered in its selected public placement after you activate it.");
      await load();
    } catch (err) { setError(err.message || "Sponsorship could not be saved."); }
    finally { setBusy(false); }
  }

  async function updateSponsorship(item, status) {
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/admin/monetization/sponsorships/" + encodeURIComponent(item.id), { method: "PATCH", body: JSON.stringify({ status }) });
      setNotice(status === "active" ? "Campaign activated. It can now appear in its public placement during its schedule." : "Campaign delivery paused or ended.");
      await load();
    } catch (err) { setError(err.message || "Sponsorship could not be updated."); }
    finally { setBusy(false); }
  }

  return <section className="panel" aria-labelledby="monetization-heading" style={{ marginTop: 20 }}>
    <div className="eyebrow dark">REVENUE & BUSINESS MANAGEMENT</div>
    <h3 id="monetization-heading">SecureID monetization</h3>
    <p>Owner-only manual revenue records and sponsorship management. Live payment collection is disabled.</p>
    {error && <p role="alert">{error}</p>}
    {notice && <p role="status">{notice}</p>}
    {overview && <>
      <div className="dashboardGrid">
        <article className="panel"><div className="eyebrow dark">RECEIVED · MANUAL RECORDS</div><h3>{money(overview.totals.paidPaise)}</h3><small>{overview.totals.paidCount} entries marked paid</small></article>
        <article className="panel"><div className="eyebrow dark">PENDING</div><h3>{money(overview.totals.pendingPaise)}</h3><small>Not collected or gateway-confirmed</small></article>
        <article className="panel"><div className="eyebrow dark">DOCUMENT STORAGE</div><h3>{(overview.storage.bytes / (1024 ** 3)).toFixed(3)} GB</h3><small>{overview.storage.documents} active documents · usage only, not a quota</small></article>
        <article className="panel"><div className="eyebrow dark">SPONSORSHIPS</div><h3>{overview.sponsorships.active} active</h3><small>{overview.sponsorships.total} campaign records</small></article>
      </div>
    </>}
    <h4>Institution plan catalogue · draft proposals</h4>
    <p><small>These are proposed prices only. Plans cannot be purchased or activated here; no payment collection or paid-service activation is enabled.</small></p>
    <div className="dashboardGrid">
      {plans.map(plan => <article className="panel" key={plan.planKey}>
        <div className="eyebrow dark">{plan.status.toUpperCase()} · NOT FOR SALE</div>
        <h3>{plan.displayName}</h3>
        <p>{plan.description}</p>
        <strong>{plan.quoteOnly ? "Custom quote" : plan.pricePaise === 0 ? "Free" : money(plan.pricePaise) + (plan.billingPeriod === "monthly" ? " / month" : "")}</strong>
        <p><small>Storage quota: {plan.storageQuotaBytes ? (Number(plan.storageQuotaBytes) / (1024 ** 3)).toFixed(2) + " GB" : "Not configured"}</small></p>
        <label>Institution storage quota (GB)
          <input type="number" min="0.001" step="0.001" placeholder="Leave blank to keep unconfigured" value={quotaDrafts[plan.planKey] ?? ""} onChange={event => setQuotaDrafts(current => ({ ...current, [plan.planKey]: event.target.value }))} />
        </label>
        <button type="button" className="secondary" disabled={busy} onClick={() => saveStorageQuota(plan)}>Save quota</button>
      </article>)}
    </div>
    <h4>Institution subscription overview</h4>
    {subscriptions.length === 0 ? <p>No institutions are registered yet.</p> : <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
        <thead><tr><th style={{ padding: 8 }}>Institution</th><th style={{ padding: 8 }}>Plan key</th><th style={{ padding: 8 }}>Status</th><th style={{ padding: 8 }}>Start</th><th style={{ padding: 8 }}>End</th></tr></thead>
        <tbody>{subscriptions.map(item => <tr key={item.institutionId}>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.institutionName}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.planKey.replaceAll("-", " ")}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.status}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{date(item.startsAt)}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{date(item.endsAt)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <h4>Admission service fee agreements</h4>
    <p><small>Configure a fee only after the institution has agreed to it. The fee is billed to the institution, never the student. Approval creates an auditable pending assessment; this does not collect money or create a payment-gateway transaction.</small></p>
    <form onSubmit={saveAdmissionFeeTerms} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
      <label>Institution
        <select required value={feeInstitutionId} onChange={event => setFeeInstitutionId(event.target.value)}>
          {institutions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </label>
      <label>Agreed admission service fee (₹)
        <input type="number" min="0.01" max="1000000000" step="0.01" required value={feeAmount} onChange={event => setFeeAmount(event.target.value)} />
      </label>
      <label>Agreement reference
        <input required maxLength={160} value={feeTermsReference} onChange={event => setFeeTermsReference(event.target.value)} placeholder="Signed agreement / approval reference" />
      </label>
      <button className="primary" disabled={busy || institutions.length === 0}>Save agreed institution fee</button>
    </form>
    <h4>Admission fee assessments</h4>
    <p><small>Assessments are generated when an institution approves an admission request. “Awaiting terms” means no fee agreement was configured at approval time. “Pending” is a record payable by the institution, not a student charge.</small></p>
    {assessments.length === 0 ? <p>No approved admissions have generated fee assessments yet.</p> : <div style={{ overflowX: "auto" }}>
      <table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
        <thead><tr><th style={{ padding: 8 }}>Institution / student</th><th style={{ padding: 8 }}>Amount</th><th style={{ padding: 8 }}>Bill to</th><th style={{ padding: 8 }}>Status</th><th style={{ padding: 8 }}>Agreement</th><th style={{ padding: 8 }}>Action</th></tr></thead>
        <tbody>{assessments.map(item => <tr key={item.id}>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.institutionName}<br/><small>{item.studentEmail || "Student account unavailable"} · {date(item.createdAt)}</small></td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.amountPaise === null ? "Not set" : money(item.amountPaise)}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>Institution</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.status}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.termsReference || "Awaiting agreement"}</td>
          <td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.status === "pending" ? <><button type="button" className="secondary" disabled={busy} onClick={() => updateAdmissionAssessment(item, "paid")}>Mark received</button> <button type="button" className="secondary" disabled={busy} onClick={() => updateAdmissionAssessment(item, "void")}>Void</button></> : "—"}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <h4>Record a subscription or service fee</h4>
    <p><small>Use this only for a fee agreed with the institution or sponsor. Marking an entry paid is a manual accounting action, not payment verification.</small></p>
    <form onSubmit={createEntry} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
      <label>Revenue type<select value={category} onChange={e => setCategory(e.target.value)}><option value="institution_subscription">College subscription</option><option value="admission_service_fee">Admission service fee</option><option value="premium_storage">Premium storage</option><option value="sponsorship">Sponsorship</option><option value="other">Other</option></select></label>
      <label>Amount (₹)<input type="number" min="0.01" max="1000000000" step="0.01" required value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label>Institution (optional)<select value={institutionId} onChange={e => setInstitutionId(e.target.value)}><option value="">Not linked</option>{institutions.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Agreement / admission reference<input maxLength={120} value={reference} onChange={e => setReference(e.target.value)} /></label>
      <label style={{ gridColumn: "1 / -1" }}>Description<input required maxLength={240} value={description} onChange={e => setDescription(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Save pending entry</button>
    </form>
    <h4>Revenue ledger</h4>
    {entries.length === 0 ? <p>No revenue entries recorded.</p> : <div style={{ overflowX: "auto" }}><table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
      <thead><tr><th style={{ padding: 8 }}>Date / description</th><th style={{ padding: 8 }}>Category</th><th style={{ padding: 8 }}>Amount</th><th style={{ padding: 8 }}>Status</th><th style={{ padding: 8 }}>Action</th></tr></thead>
      <tbody>{entries.map(entry => <tr key={entry.id}><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{entry.description}<br/><small>{entry.institutionName || "No institution"} · {date(entry.createdAt)}</small></td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{entry.category.replaceAll("_", " ")}</td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{money(entry.amountPaise)}</td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{entry.status}</td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{entry.status === "pending" ? <><button className="secondary" disabled={busy} onClick={() => updateEntry(entry, "paid")}>Mark received</button> <button className="secondary" disabled={busy} onClick={() => updateEntry(entry, "void")}>Void</button></> : "—"}</td></tr>)}</tbody>
      </table></div>}
    <h4>Sponsorship management</h4>
    <p><small>Only generic campaigns appear in public information pages. Every placement is labelled Sponsored; delivery never targets users using identity documents, student records or sensitive personal information. Campaigns must use HTTPS destinations and can be paused immediately.</small></p>
    <form onSubmit={createSponsorship} style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(180px,1fr))", gap: 10 }}>
      <label>Sponsor name<input required maxLength={120} value={sponsorName} onChange={e => setSponsorName(e.target.value)} /></label>
      <label>Campaign name<input required maxLength={120} value={campaignName} onChange={e => setCampaignName(e.target.value)} /></label>
      <label>Public placement<select value={placementKey} onChange={e => setPlacementKey(e.target.value)}><option value="public_home">Public home</option><option value="scholarships_info">Scholarship information</option><option value="institution_directory">Institution directory</option></select></label>
      <label>Sponsored message<input required maxLength={280} value={creativeText} onChange={e => setCreativeText(e.target.value)} placeholder="Short, factual campaign message" /></label>
      <label>Destination URL (HTTPS)<input required type="url" pattern="https://.+" value={destinationUrl} onChange={e => setDestinationUrl(e.target.value)} placeholder="https://example.org/campaign" /></label>
      <label>Start delivery (optional)<input type="datetime-local" value={campaignStartsAt} onChange={e => setCampaignStartsAt(e.target.value)} /></label>
      <label>End delivery (optional)<input type="datetime-local" value={campaignEndsAt} onChange={e => setCampaignEndsAt(e.target.value)} /></label>
      <button className="primary" disabled={busy}>Save sponsorship draft</button>
    </form>
    {sponsorships.length > 0 && <div style={{ overflowX: "auto", marginTop: 12 }}><table style={{ width: "100%", borderCollapse: "collapse", textAlign: "left" }}>
      <thead><tr><th style={{ padding: 8 }}>Sponsor / campaign</th><th style={{ padding: 8 }}>Placement</th><th style={{ padding: 8 }}>Label</th><th style={{ padding: 8 }}>Status</th><th style={{ padding: 8 }}>Action</th></tr></thead>
      <tbody>{sponsorships.map(item => <tr key={item.id}><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.sponsorName}<br/><small>{item.campaignName}</small></td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.placementKey?.replaceAll("_", " ") || "public home"}<br/><small>{item.creativeText}</small></td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.placementLabel}</td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.status}<br/><small>{date(item.startsAt)} – {date(item.endsAt)}</small></td><td style={{ padding: 8, borderTop: "1px solid var(--border,#ddd)" }}>{item.status === "draft" || item.status === "paused" ? <button className="secondary" disabled={busy} onClick={() => updateSponsorship(item, "active")}>Activate delivery</button> : item.status === "active" ? <button className="secondary" disabled={busy} onClick={() => updateSponsorship(item, "paused")}>Pause delivery</button> : "—"}</td></tr>)}</tbody>
      </table></div>}
    <p><small>Billing mode: {overview?.billingMode || "loading"} · Live payments: disabled · No external payment provider connected.</small></p>
    <button type="button" className="secondary" onClick={load} disabled={busy}>Refresh revenue data</button>
  </section>;
}
