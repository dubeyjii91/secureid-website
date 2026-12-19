import { useEffect, useState } from "react";
import "./college-workspace.css";
import "./institution-trust-layout.css";
import api from "./api.js";
import HostelManagement from "./HostelManagement.jsx";
import ScholarshipManagement from "./ScholarshipManagement.jsx";
import InstitutionModules from "./InstitutionModules.jsx";
import ParentLinkManager from "./ParentLinkManager.jsx";
import InstitutionSchoolPosts from "./institution-modules/InstitutionSchoolPosts.jsx";
import StudentAdmissions from "./StudentAdmissions.jsx";
import InstitutionPartnershipStatus from "./InstitutionPartnershipStatus.jsx";
import SchoolRegistrationPanel from "./SchoolRegistrationPanel.jsx";
import InstitutionAttendanceManager from "./institution-modules/InstitutionAttendanceManager.jsx";

const initialForm = { institutionName: "", role: "Student", studentCount: "Under 500", workflows: ["Student onboarding", "Document submission tracking"], notes: "" };

export default function CollegeWorkspace() {
  const [form, setForm] = useState(initialForm);
  const [requests, setRequests] = useState([]);
  const [memberships, setMemberships] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [mySubmissions, setMySubmissions] = useState([]);
  const [reviewQueue, setReviewQueue] = useState([]);
  const [selectedInstitutionId, setSelectedInstitutionId] = useState("");
  const [selectedDocumentId, setSelectedDocumentId] = useState("");
  const [submissionPurpose, setSubmissionPurpose] = useState("College enrollment review");
  const [consent, setConsent] = useState(false);
  const [fileAccessConsent, setFileAccessConsent] = useState(false);
  const [reviewNotes, setReviewNotes] = useState({});
  const [auditHistory, setAuditHistory] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [staffEmail, setStaffEmail] = useState("");
  const [staffDirectory, setStaffDirectory] = useState([]);
  const [staffInvitations, setStaffInvitations] = useState([]);
  const [staffBusy, setStaffBusy] = useState(false);
  const [staffInviteEmail, setStaffInviteEmail] = useState("");
  const [staffInviteLink, setStaffInviteLink] = useState("");
  const [staffInviteBusy, setStaffInviteBusy] = useState(false);
  const [staffInviteMessage, setStaffInviteMessage] = useState("");

  async function loadRequests() {
    setLoading(true);
    setError("");
    try {
      const [requestData, membershipData] = await Promise.all([
        api("/api/college-pilot/requests", { cache: "no-store" }),
        api("/api/institutions/memberships", { cache: "no-store" })
      ]);
      const nextMemberships = membershipData.memberships || [];
      setRequests(requestData.requests || []);
      setMemberships(nextMemberships);
      const active = nextMemberships.filter(item => item.status === "active");
      // Warden is an exclusive operational role in this workspace. Do not let a
      // legacy/base Student or Reviewer membership expose scholarship workflows.
      const hasWardenRole = active.some(item => item.role === "warden");
      const students = hasWardenRole ? [] : active.filter(item => item.role === "student");
      const reviewers = hasWardenRole ? [] : active.filter(item => ["reviewer", "institution_admin", "read_only"].includes(item.role));
      if (students.length) {
        const [documentData, submissionData] = await Promise.all([
          api("/api/documents", { cache: "no-store" }),
          api("/api/institutions/my-review-submissions", { cache: "no-store" })
        ]);
        setDocuments(documentData.documents || []);
        setMySubmissions(submissionData.submissions || []);
        setSelectedInstitutionId(current => students.some(item => item.institutionId === current) ? current : "");
        setSelectedDocumentId(current => (documentData.documents || []).some(item => item.id === current) ? current : (documentData.documents || [])[0]?.id || "");
      } else {
        setDocuments([]);
        setMySubmissions([]);
      }
      if (reviewers.length) {
        const queueData = await api("/api/institutions/review-queue", { cache: "no-store" });
        setReviewQueue(queueData.submissions || []);
      } else {
        setReviewQueue([]);
      }
    } catch (err) {
      setError(err.message || "Could not load workspace data. Please sign in again and retry.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadRequests(); }, []);

  async function loadStaff(institutionId) {
    if (!institutionId) { setStaffDirectory([]); setStaffInvitations([]); return; }
    try {
      const [data, invitationData] = await Promise.all([
        api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-memberships`, { cache: "no-store" }),
        api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-invitations`, { cache: "no-store" })
      ]);
      setStaffDirectory(data.staff || []);
      setStaffInvitations(invitationData.invitations || []);
    } catch (err) {
      setStaffDirectory([]);
      setStaffInvitations([]);
      setError(err.message || "Staff directory could not be loaded.");
    }
  }

  async function updateStaffStatus(item, status) {
    const institutionId = activeInstitutionAdmins[0]?.institutionId;
    if (!institutionId || !item?.membershipId) return;
    setStaffBusy(true); setError(""); setMessage("");
    try {
      await api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-memberships/${encodeURIComponent(item.membershipId)}`, {
        method: "PATCH", body: JSON.stringify({ status })
      });
      setStaffDirectory(current => current.map(row => row.membershipId === item.membershipId ? { ...row, status } : row));
      setMessage(status === "active" ? "Staff access restored." : "Staff access suspended.");
    } catch (err) {
      setError(err.message || "Staff access could not be updated.");
    } finally { setStaffBusy(false); }
  }

  async function addStaff(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    const institutionId = activeInstitutionAdmins[0]?.institutionId;
    const email = staffEmail.trim();
    if (!institutionId) {
      setError("This account does not have an active Institution Admin membership for this school. Ask the SecureID owner to verify the principal's institution membership.");
      return;
    }
    if (!email) {
      setError("Enter the staff member's verified SecureID email address.");
      return;
    }
    setStaffBusy(true);
    try {
      const data = await api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-memberships`, {
        method: "POST", body: JSON.stringify({ email })
      });
      setStaffEmail("");
      setStaffDirectory(current => [...current.filter(item => item.userId !== data.staff.userId), data.staff]);
      setMessage("Teacher / staff access activated. The staff member can now sign in to the SecureID app.");
    } catch (err) {
      setError(err.message || "Teacher / staff access could not be activated. Check the institution connection and permissions, then retry.");
    } finally { setStaffBusy(false); }
  }

  async function issueStaffInvitation(emailValue) {
    const institutionId = activeInstitutionAdmins[0]?.institutionId;
    const email = String(emailValue || "").trim().toLowerCase();
    setError(""); setMessage(""); setStaffInviteMessage(""); setStaffInviteLink("");
    if (!institutionId || !email) return;
    setStaffInviteBusy(true);
    try {
      const data = await api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-invitations`, {
        method: "POST", body: JSON.stringify({ email })
      });
      setStaffInviteEmail("");
      setStaffInviteLink(`${window.location.origin}${data.invitation.acceptancePath}`);
      setStaffInviteMessage(`A new invitation link for ${data.invitation.email} is ready. The previous pending link was revoked; this link expires ${new Date(data.invitation.expiresAt).toLocaleString()}.`);
      await loadStaff(institutionId);
    } catch (err) {
      setError(err.message || "Staff invitation could not be created.");
    } finally { setStaffInviteBusy(false); }
  }

  async function createStaffInvitation(event) {
    event.preventDefault();
    await issueStaffInvitation(staffInviteEmail);
  }

  async function resendStaffInvitation(email) {
    await issueStaffInvitation(email);
  }

  async function revokeStaffInvitation(invitation) {
    const institutionId = activeInstitutionAdmins[0]?.institutionId;
    if (!institutionId || !invitation?.id) return;
    setStaffInviteBusy(true); setError(""); setStaffInviteMessage(""); setStaffInviteLink("");
    try {
      await api(`/api/institutions/${encodeURIComponent(institutionId)}/staff-invitations/${encodeURIComponent(invitation.id)}`, { method: "DELETE" });
      setStaffInvitations(current => current.map(item => item.id === invitation.id ? { ...item, revokedAt: new Date().toISOString() } : item));
      setStaffInviteMessage(`Invitation for ${invitation.email} was revoked. Its link can no longer be used.`);
    } catch (err) {
      setError(err.message || "Staff invitation could not be revoked.");
    } finally { setStaffInviteBusy(false); }
  }

  async function acceptStaffInvitation() {
    const token = new URLSearchParams(window.location.search).get("token");
    if (!token) return;
    setStaffInviteBusy(true); setError(""); setMessage("");
    try {
      const data = await api("/api/institutions/staff-invitations/accept", {
        method: "POST", body: JSON.stringify({ token })
      });
      window.history.replaceState({}, "", window.location.pathname);
      setMessage(`Staff access activated for ${data.membership.institutionName}. You can now use SecureID staff attendance.`);
      await loadRequests();
    } catch (err) {
      setError(err.message || "Invitation could not be accepted. Sign in with the invited verified email and retry.");
    } finally { setStaffInviteBusy(false); }
  }

  const update = (key, value) => setForm(current => ({ ...current, [key]: value }));
  const toggleWorkflow = workflow => update("workflows", form.workflows.includes(workflow)
    ? form.workflows.filter(item => item !== workflow)
    : [...form.workflows, workflow]);

  async function submit(event) {
    event.preventDefault();
    setMessage("");
    setError("");
    setSaving(true);
    try {
      const data = await api("/api/college-pilot/requests", { method: "POST", body: JSON.stringify(form) });
      setRequests(current => [data.request, ...current]);
      setForm(initialForm);
      setMessage("Pilot interest saved securely. This is a request for follow-up, not a paid subscription or confirmed college partnership.");
    } catch (err) {
      setError(err.message || "Request could not be saved. Please retry.");
    } finally {
      setSaving(false);
    }
  }

  async function submitDocument(event) {
    event.preventDefault();
    setMessage("");
    setError("");
    setSaving(true);
    try {
      await api("/api/institutions/review-submissions", {
        method: "POST",
        body: JSON.stringify({ institutionId: selectedInstitutionId, documentId: selectedDocumentId, purpose: submissionPurpose, consent, fileAccessConsent, ...(fileAccessConsent ? { fileAccessConsentVersion: "college-review-file-v1" } : {}) })
      });
      setConsent(false);
      setFileAccessConsent(false);
      setMessage(fileAccessConsent ? "Your document reference was submitted to the selected school / college. The institution can preview the selected file for 30 days under your separate file-sharing consent." : "Your document reference was submitted to the selected school / college. The institution receives metadata only; the file remains private.");
      await loadRequests();
    } catch (err) {
      setError(err.message || "Document submission could not be created.");
    } finally {
      setSaving(false);
    }
  }

  async function withdrawSubmission(id) {
    setError("");
    setMessage("");
    try {
      await api(`/api/institutions/review-submissions/${encodeURIComponent(id)}`, { method: "DELETE" });
      setMessage("Your review submission was withdrawn.");
      await loadRequests();
    } catch (err) {
      setError(err.message || "Could not withdraw this submission.");
    }
  }

  async function grantFileAccess(id) {
    setError(""); setMessage("");
    try {
      await api(`/api/institutions/review-submissions/${encodeURIComponent(id)}/file-access-consent`, {
        method: "POST", body: JSON.stringify({ consent: true, consentVersion: "college-review-file-v1" })
      });
      setMessage("Document preview access granted to this institution for 30 days.");
      await loadRequests();
    } catch (err) { setError(err.message || "Document-viewing consent could not be granted."); }
  }

  async function revokeFileAccess(id) {
    setError(""); setMessage("");
    try {
      await api(`/api/institutions/review-submissions/${encodeURIComponent(id)}/file-access-consent`, { method: "DELETE" });
      setMessage("Institution document-viewing access has been revoked.");
      await loadRequests();
    } catch (err) { setError(err.message || "Document-viewing access could not be revoked."); }
  }

  async function changeReview(id, status) {
    setError("");
    setMessage("");
    try {
      await api(`/api/institutions/review-submissions/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({ status, reviewNote: reviewNotes[id] || "" })
      });
      setMessage("Institution review status updated. This is an administrative review, not government verification.");
      await loadRequests();
    } catch (err) {
      setError(err.message || "Review status could not be updated.");
    }
  }

  async function showAudit(id) {
    try {
      const data = await api(`/api/institutions/review-submissions/${encodeURIComponent(id)}/audit`, { cache: "no-store" });
      const previewEvents = (data.documentAccess || []).map(entry => ({ action: `document_preview_${entry.outcome}`, fromStatus: null, toStatus: null, createdAt: entry.createdAt, actorEmail: entry.actorEmail }));
      setAuditHistory(current => ({ ...current, [id]: [...(data.audit || []), ...previewEvents].sort((a,b) => String(a.createdAt).localeCompare(String(b.createdAt))) }));
    } catch (err) {
      setError(err.message || "Audit history could not be loaded.");
    }
  }

  const activeInstitutionRoles = memberships.filter(item => item.status === "active").map(item => item.role);
  // Warden remains an exclusive operational workspace; it never inherits the
  // broader Institution Admin dashboard or scholarship controls.
  const hasActiveWarden = activeInstitutionRoles.includes("warden");
  const activeInstitutionAdmins = memberships.filter(item => item.status === "active" && item.role === "institution_admin");
  const isInstitutionAdminWorkspace = activeInstitutionAdmins.length > 0 && !hasActiveWarden;
  const activeStudents = hasActiveWarden ? [] : memberships.filter(item => item.status === "active" && item.role === "student");
  const activeReviewers = hasActiveWarden ? [] : memberships.filter(item => item.status === "active" && ["reviewer", "institution_admin", "read_only"].includes(item.role));
  const canReview = !hasActiveWarden && memberships.some(item => item.status === "active" && ["reviewer", "institution_admin"].includes(item.role));
  const canSeeHostel = hasActiveWarden || activeInstitutionRoles.some(role => ["student", "reviewer", "institution_admin", "read_only"].includes(role));
  const canSeeScholarship = !hasActiveWarden && activeInstitutionRoles.some(role => ["student", "reviewer", "institution_admin", "read_only"].includes(role));
  const hasActiveInstitutionMembership = memberships.some(item => item.status === "active");
  const activeMembershipCount = memberships.filter(item => item.status === "active").length;
  const institutionNames = [...new Set(activeInstitutionAdmins.map(item => item.institutionName))];
  useEffect(() => { if (isInstitutionAdminWorkspace) loadStaff(activeInstitutionAdmins[0]?.institutionId); else { setStaffDirectory([]); setStaffInvitations([]); } }, [isInstitutionAdminWorkspace, activeInstitutionAdmins[0]?.institutionId]);

  return <section className="content collegeWorkspace">
    <div className="functionHero">
      <div><div className="eyebrow dark">{isInstitutionAdminWorkspace ? "INSTITUTION ADMIN · CONTROL CENTER" : hasActiveWarden ? "WARDEN · HOSTEL OPERATIONS" : "INSTITUTIONAL WORKSPACE · PILOT"}</div><h2>{isInstitutionAdminWorkspace ? "Institution Admin Dashboard" : hasActiveWarden ? "Hostel Operations Workspace" : "School & College Management"}</h2><p>{isInstitutionAdminWorkspace ? "Manage school classes and sections, admissions, student and guardian records, teachers and staff, attendance, fees, exams and results, timetable, homework, notices, holidays, library, certificates and reports. All records and actions remain scoped to your active institution membership." : hasActiveWarden ? "Manage assigned hostel applications, buildings, rooms, occupancy and allocations. Scholarship and institution-wide administration remain unavailable to Warden accounts." : "Student-controlled document submissions, institution review tracking and accountable access boundaries. College staff do not receive file access through this review queue."}</p></div>
      <div className="collegeHeroIcon" aria-hidden="true">🏫</div>
    </div>
    {new URLSearchParams(window.location.search).has("token") && <section className="panel collegeReviewPanel" aria-label="Accept school staff invitation">
      <div className="eyebrow dark">STAFF INVITATION</div><h2>Join your school as Teacher / Staff</h2>
      <p className="lead">Sign in with the email address the principal invited, verify that email, then accept the invitation to activate staff attendance access.</p>
      <button type="button" className="primary" disabled={staffInviteBusy} onClick={acceptStaffInvitation}>{staffInviteBusy ? "Accepting invitation…" : "Accept staff invitation"}</button>
    </section>}
    {!hasActiveInstitutionMembership && !hasActiveWarden && <SchoolRegistrationPanel />}
    {isInstitutionAdminWorkspace && <InstitutionPartnershipStatus />}
    {isInstitutionAdminWorkspace && <section className="panel collegeReviewPanel" aria-labelledby="staff-onboarding-heading">
      <div className="eyebrow dark">SCHOOL STAFF ACCESS</div>
      <h2 id="staff-onboarding-heading">Teachers & staff</h2>
      <p className="lead">Staff must first create a SecureID account and verify their email. Add the same verified email here to activate Teacher / Staff attendance access for this school.</p>
      <form className="collegeSubmissionForm" onSubmit={addStaff}>
        <label>Verified SecureID staff email<input type="email" autoComplete="email" required maxLength={254} value={staffEmail} onChange={event => setStaffEmail(event.target.value)} placeholder="teacher@example.com" /></label>
        <button className="primary" type="submit" disabled={staffBusy || !staffEmail.trim()}>{staffBusy ? "Activating access…" : "Activate teacher / staff access"}</button>
      </form>
      <form className="collegeSubmissionForm" onSubmit={createStaffInvitation}>
        <label>Invite a new teacher / staff member<input type="email" autoComplete="email" required maxLength={254} value={staffInviteEmail} onChange={event => setStaffInviteEmail(event.target.value)} placeholder="teacher@example.com" /></label>
        <button className="secondary" type="submit" disabled={staffInviteBusy || !staffInviteEmail.trim()}>{staffInviteBusy ? "Creating invitation…" : "Create staff invitation link"}</button>
      </form>
      {staffInviteMessage && <p className="collegePrivacyNote" role="status">{staffInviteMessage}</p>}
      {staffInviteLink && <div className="collegeRequest"><label>Secure invitation link<input readOnly value={staffInviteLink} onFocus={event => event.target.select()} /></label><button type="button" className="secondary" onClick={() => navigator.clipboard?.writeText(staffInviteLink)}>Copy invitation link</button></div>}
      <h3>Pending staff invitations</h3>
      {staffInvitations.filter(item => !item.acceptedAt && !item.revokedAt).length === 0
        ? <p className="lead">No pending staff invitations.</p>
        : <div className="collegeRequestList">{staffInvitations.filter(item => !item.acceptedAt && !item.revokedAt).map(item => {
          const expired = Date.parse(item.expiresAt) <= Date.now();
          return <article className="collegeRequest" key={item.id}>
            <strong>{item.email}</strong><span className="collegeStatus">{expired ? "Expired" : "Pending"}</span>
            <small>Created {new Date(item.createdAt).toLocaleDateString()} · {expired ? "Link expired" : "Expires"} {new Date(item.expiresAt).toLocaleString()}</small>
            <div className="collegeReviewButtons">
              <button type="button" className="secondary" disabled={staffInviteBusy} onClick={() => resendStaffInvitation(item.email)}>{expired ? "Create new link" : "Resend new link"}</button>
              <button type="button" className="secondary" disabled={staffInviteBusy} onClick={() => revokeStaffInvitation(item)}>Revoke invitation</button>
            </div>
          </article>;
        })}</div>}
      <h3>Active staff memberships</h3>
      {staffDirectory.length === 0 ? <p className="lead">No staff accounts are linked yet. After activation, staff can sign in to the native SecureID app.</p> : <div className="collegeRequestList">{staffDirectory.map(item => <article className="collegeRequest" key={item.membershipId}><strong>{item.email}</strong><span className="collegeStatus">{item.status === "active" ? "Active" : "Suspended"}</span><small>Teacher / Staff · Added {new Date(item.joinedAt).toLocaleDateString()}</small><button type="button" className="secondary" disabled={staffBusy} onClick={() => updateStaffStatus(item, item.status === "active" ? "suspended" : "active")}>{item.status === "active" ? "Suspend access" : "Restore access"}</button></article>)}</div>}
      <p className="collegePrivacyNote">Only an active Institution Admin with MFA can activate staff. Unverified accounts, unknown emails and duplicate school memberships are rejected.</p>
    </section>}
    {isInstitutionAdminWorkspace && <section className="collegeValueGrid institutionAdminOverview" aria-label="Institution administration overview">
      <article className="panel"><span className="collegeStep">01</span><h3>Institution access</h3><p>{institutionNames.length ? institutionNames.join(" · ") : "Your assigned institution"}</p><small>{activeMembershipCount} active membership{activeMembershipCount === 1 ? "" : "s"} on this account</small></article>
      <article className="panel"><span className="collegeStep">02</span><h3>Student review queue</h3><p>{reviewQueue.length} submission{reviewQueue.length === 1 ? "" : "s"} currently visible to your institution role.</p><small>Review decisions are audited</small></article>
      <article className="panel"><span className="collegeStep">03</span><h3>School management modules</h3><p>Students, staff, classes, attendance, fees, exams, timetable, homework, notices, library, certificates and reports.</p><small>Access is role- and subscription-controlled</small></article>
    </section>}
    {!isInstitutionAdminWorkspace && !hasActiveWarden && <div className="collegeValueGrid collegeIntroGrid">
      <article className="panel"><span className="collegeStep">01</span><h3>Student onboarding</h3><p>Students manage their own SecureID profile and documents, then choose what to submit.</p><small>Explicit consent · Student-controlled</small></article>
      <article className="panel"><span className="collegeStep">02</span><h3>Submission review</h3><p>Assigned reviewers can track submissions and record administrative review outcomes.</p><small>Institution-scoped · Audited</small></article>
      <article className="panel"><span className="collegeStep">03</span><h3>Institution controls</h3><p>Memberships are provisioned by a trusted SecureID operator and protected by MFA.</p><small>No public self-assigned roles</small></article>
    </div>}
    <section className="panel collegeMembershipPanel" aria-labelledby="college-membership-heading">
      <div className="eyebrow dark">INSTITUTION ACCESS</div><h2 id="college-membership-heading">Your school / college memberships</h2>
      {loading ? <p>Checking your institution access…</p> : memberships.length === 0
        ? <p className="lead">No institution membership is assigned to this account yet. Access is provisioned by a trusted SecureID operator; you cannot grant yourself staff or administrator permissions.</p>
        : <div className="collegeRequestList">{memberships.map(item => <article className="collegeRequest" key={item.institutionId}><strong>{item.institutionName}</strong><span className="collegeStatus">{item.status === "active" ? "Active membership" : "Membership suspended"}</span><small>Role: {item.role.replaceAll("_", " ")} · Joined {new Date(item.joinedAt).toLocaleDateString()}</small></article>)}</div>}
    </section>

    {activeStudents.length > 0 && <section className="panel collegeReviewPanel">
      <div className="eyebrow dark">STUDENT DOCUMENT SUBMISSION</div><h2>Submit a document for school / college review</h2>
      <p className="lead">Choose a document already in your SecureID Vault. The default submission shares metadata only. You can separately authorize an encrypted file preview for 30 days and revoke that access at any time.</p>
      <form className="collegeSubmissionForm" onSubmit={submitDocument}>
        <label>Institution<select value={selectedInstitutionId} onChange={event => setSelectedInstitutionId(event.target.value)} required><option value="">Choose institution…</option>{activeStudents.map(item => <option key={item.institutionId} value={item.institutionId}>{item.institutionName}</option>)}</select><button type="button" className="secondary" disabled={!selectedInstitutionId || saving} onClick={() => setSelectedInstitutionId("")}>Clear selection</button></label>
        <label>Document from your vault<select value={selectedDocumentId} onChange={event => setSelectedDocumentId(event.target.value)} required><option value="">Choose a document</option>{documents.map(doc => <option key={doc.id} value={doc.id}>{doc.name} · {doc.category}</option>)}</select><button type="button" className="secondary" disabled={!selectedDocumentId || saving} onClick={() => setSelectedDocumentId("")}>Clear selection</button></label>
        <label>Purpose<select value={submissionPurpose} onChange={event => setSubmissionPurpose(event.target.value)} required><option>College enrollment review</option><option>Scholarship application</option><option>Hostel admission</option><option>Exam registration</option><option>Student identity record</option></select></label>
        <p className="collegePrivacyNote">Consent text (college-review-v1): “I consent to submit the selected document reference, filename, document category, selected institution, and stated review purpose to that institution for the purpose shown. I understand that this workflow shares document metadata only and does not grant the institution access to the document file itself. I can withdraw an open submission while it is still awaiting review or correction. An institution’s review outcome is an administrative decision and is not government or identity verification.”</p>
        <label className="collegeConsent"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />I agree to the college-review-v1 consent text above (metadata only).</label>
        <p className="collegePrivacyNote">Optional separate permission (college-review-file-v1): “I authorize active reviewers, institution administrators and read-only institution members at the selected institution to preview the actual selected document file for this review. This permission expires after 30 days and I can revoke it at any time. Every preview attempt is audited. This does not verify the document or identity.”</p>
        <label className="collegeConsent"><input type="checkbox" checked={fileAccessConsent} onChange={event => setFileAccessConsent(event.target.checked)} />I separately authorize secure document preview for 30 days.</label>
        <button className="primary" type="submit" disabled={saving || !selectedDocumentId || !consent}>Submit for college review</button>
      </form>
      {documents.length === 0 && <p className="collegeAlert">Your Document Vault is empty. Add a document there before submitting it for college review.</p>}
      <h3>Your submissions</h3>
      {mySubmissions.length === 0 ? <p className="lead">You have not submitted any documents for college review.</p> : <div className="collegeRequestList">{mySubmissions.map(item => <article className="collegeRequest" key={item.id}><strong>{item.documentName}</strong><span className="collegeStatus">{item.status.replaceAll("_", " ")}</span><small>{item.institutionName} · {item.purpose} · Consent {item.consentVersion || "legacy"} · {new Date(item.consentedAt || item.createdAt).toLocaleString()}</small>{item.reviewNote && <p>{item.reviewNote}</p>}<small>Document file access: {item.fileAccessConsentedAt && item.fileAccessConsentVersion === "college-review-file-v1" && item.fileAccessExpiresAt && Date.parse(item.fileAccessExpiresAt)>Date.now() ? `Authorized until ${new Date(item.fileAccessExpiresAt).toLocaleString()}` : "Metadata only — file not shared"}</small>{item.fileAccessConsentedAt ? <button type="button" className="secondary" onClick={() => revokeFileAccess(item.id)}>Revoke document access</button> : ["submitted","needs_correction","approved"].includes(item.status) ? <button type="button" className="secondary" onClick={() => grantFileAccess(item.id)}>Authorize file preview for 30 days</button> : null}{["submitted", "needs_correction"].includes(item.status) && <button type="button" className="secondary" onClick={() => withdrawSubmission(item.id)}>Withdraw submission</button>}<button type="button" className="secondary" onClick={() => showAudit(item.id)}>View audit history</button>{auditHistory[item.id] && <ul className="collegeAuditList">{auditHistory[item.id].map((entry,index) => <li key={index}>{entry.action.replaceAll("_"," ")} · {entry.actorEmail || "account"} · {entry.toStatus || entry.fromStatus || "event"} · {new Date(entry.createdAt).toLocaleString()}</li>)}</ul>}</article>)}</div>}
    </section>}

    {memberships.filter(item => item.status === "active" && ["student","reviewer"].includes(item.role)).map(item => <section className="panel collegeReviewPanel institutionSchoolFeeds" key={item.institutionId}>
      <div className="eyebrow dark">SCHOOL UPDATES · {item.role === "student" ? "STUDENT FEED" : "TEACHER / STAFF FEED"}</div>
      <h2>{item.institutionName} · Homework & Notices</h2>
      <InstitutionSchoolPosts institutionId={item.institutionId} type="homework"/>
      <InstitutionSchoolPosts institutionId={item.institutionId} type="notice"/>
    </section>)}
    <StudentAdmissions memberships={memberships} adminInstitutions={isInstitutionAdminWorkspace ? activeInstitutionAdmins : []} />

    {isInstitutionAdminWorkspace && <InstitutionAttendanceManager institutionId={activeInstitutionAdmins[0]?.institutionId} /> }

    {isInstitutionAdminWorkspace && <InstitutionModules institutionId={activeInstitutionAdmins[0]?.institutionId} /> }

    {isInstitutionAdminWorkspace && <ParentLinkManager institutionId={activeInstitutionAdmins[0]?.institutionId} /> }

    {isInstitutionAdminWorkspace && <div className="panel institutionAdminNotice"><div className="eyebrow dark">ADMINISTRATOR RESPONSIBILITIES</div><h3>Manage operations, not platform ownership</h3><p className="lead">You can administer the institution's operational workflows and review queues. Platform-wide account provisioning, role grants, subscription changes and owner security controls remain restricted to the SecureID Owner.</p></div>}

    {activeReviewers.length > 0 && <section className="panel collegeReviewPanel">
      <div className="eyebrow dark">INSTITUTION REVIEW QUEUE</div><h2>Student submissions</h2>
      <p className="lead">Queue access is limited to active institution reviewer, institution administrator and read-only memberships. Actual file preview is available only when the student has separately authorized it and the 30-day consent is still valid.</p>
      {reviewQueue.length === 0 ? <p className="lead">No student submissions are waiting in your institution queue.</p> : <div className="collegeRequestList">{reviewQueue.map(item => <article className="collegeRequest" key={item.id}><strong>{item.documentName}</strong><span className="collegeStatus">{item.status.replaceAll("_"," ")}</span><small>{item.institutionName} · Student account: {item.studentUserId} · {item.documentCategory} · {item.purpose}</small>{item.fileAccessConsentedAt && item.fileAccessConsentVersion === "college-review-file-v1" && item.fileAccessExpiresAt && Date.parse(item.fileAccessExpiresAt)>Date.now() ? <a className="secondary" href={`/api/institutions/review-submissions/${encodeURIComponent(item.id)}/document`} target="_blank" rel="noopener noreferrer">Preview student-authorized document</a> : <small>Metadata only · Student has not authorized file preview</small>}<button type="button" className="secondary" onClick={() => showAudit(item.id)}>View audit history</button>{auditHistory[item.id] && <ul className="collegeAuditList">{auditHistory[item.id].map((entry,index)=><li key={index}>{entry.action.replaceAll("_"," ")} · {entry.actorEmail || "account"} · {entry.toStatus || entry.fromStatus || "event"} · {new Date(entry.createdAt).toLocaleString()}</li>)}</ul>}{canReview && ["submitted","needs_correction"].includes(item.status) && <div className="collegeReviewActions"><label>Review note (optional)<textarea maxLength={500} rows={2} value={reviewNotes[item.id] || ""} onChange={event => setReviewNotes(current => ({...current,[item.id]:event.target.value}))} placeholder="Give the student a concise administrative note." /></label><div className="collegeReviewButtons"><button type="button" className="secondary" onClick={() => changeReview(item.id,"needs_correction")}>Needs correction</button><button type="button" className="secondary" onClick={() => changeReview(item.id,"rejected")}>Reject</button><button type="button" className="primary" onClick={() => changeReview(item.id,"approved")}>Approve</button></div></div>}</article>)}</div>}
      <p className="collegePrivacyNote">“Approved” and “rejected” are institution workflow decisions only. They do not mean SecureID or a government authority has verified the document or the student's identity.</p>
    </section>}

    {canSeeHostel && <HostelManagement />}
    {canSeeScholarship && <ScholarshipManagement />}
    {!canSeeHostel && !canSeeScholarship && <div className="panel"><h3>Institution access</h3><p>Your account is currently a normal SecureID user. Ask the institution administrator or SecureID Owner to verify and provision the appropriate institution role before hostel or scholarship tools appear.</p></div>}

    {!hasActiveInstitutionMembership && <div className="collegeColumns collegeWorkspaceColumns">
      <form className="panel collegePilotForm" onSubmit={submit}>
        <div className="eyebrow dark">PILOT INTEREST</div><h2>Register school / college interest</h2>
        <p className="lead">Use a college name and general workflow needs only. Do not enter student names, identity numbers, documents, OTPs or other sensitive data here.</p>
        <label>School / college name<input required maxLength={120} value={form.institutionName} onChange={e => update("institutionName", e.target.value)} placeholder="e.g. Example College" /></label>
        <label>Your role<select value={form.role} onChange={e => update("role", e.target.value)}><option>Student</option><option>Faculty</option><option>College administrator</option><option>IT / security team</option><option>Other</option></select></label>
        <label>Approximate student population<select value={form.studentCount} onChange={e => update("studentCount", e.target.value)}><option>Under 500</option><option>500–2,000</option><option>2,001–10,000</option><option>Over 10,000</option><option>Not sure</option></select></label>
        <fieldset><legend>Workflows you want to explore</legend>{["Student onboarding", "Document submission tracking", "Staff review queue", "Shareable student credentials", "Audit history and reports"].map(workflow => <label className="collegeCheck" key={workflow}><input type="checkbox" checked={form.workflows.includes(workflow)} onChange={() => toggleWorkflow(workflow)} />{workflow}</label>)}</fieldset>
        <label>Notes (optional)<textarea maxLength={500} value={form.notes} onChange={e => update("notes", e.target.value)} placeholder="Describe the problem you want the pilot to solve (no personal data)." rows={3} /></label>
        <button className="primary" type="submit" disabled={saving || form.workflows.length === 0}>{saving ? "Saving securely…" : "Save pilot interest"}</button>
      </form>
      <section className="panel collegeRequestPanel"><div className="eyebrow dark">YOUR REQUESTS</div><h2>Saved pilot interest</h2><p className="lead">Only requests submitted by your signed-in account appear here.</p>
        {loading ? <p>Loading your requests…</p> : requests.length === 0 ? <div className="collegeEmpty"><span>📋</span><strong>No requests yet</strong><p>Submit the form to record a school or college pilot interest.</p></div> : <div className="collegeRequestList">{requests.map(item => <article key={item.id} className="collegeRequest"><strong>{item.institutionName}</strong><span className="collegeStatus">{item.status === "received" ? "Interest received" : item.status}</span><small>{new Date(item.createdAt).toLocaleString()}</small><p>{item.workflows.join(" · ")}</p></article>)}</div>}
      </section>
    </div>}
    {error && <p className="collegeAlert error" role="alert">{error}</p>}{message && <p className="collegeAlert" role="status">{message}</p>}
  </section>;
}
