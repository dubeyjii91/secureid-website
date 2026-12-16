import { useCallback, useEffect, useRef, useState } from "react";
import api from "../api.js";
import "./InstitutionAttendanceManager.css";

const QR_REFRESH_MS = 18_000;

function formatDate(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString();
}

export default function InstitutionAttendanceManager({ institutionId }) {
  const retryTimer = useRef(null);
  const [sessions, setSessions] = useState([]);
  const [activeSession, setActiveSession] = useState(null);
  const [qrImage, setQrImage] = useState("");
  const [qrExpiresAt, setQrExpiresAt] = useState("");
  const [countdown, setCountdown] = useState(0);
  const [title, setTitle] = useState("Staff attendance");
  const [records, setRecords] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const loadSessions = useCallback(async () => {
    if (!institutionId) return;
    const result = await api(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions`, { cache: "no-store" });
    const nextSessions = result.sessions || [];
    setSessions(nextSessions);
    return nextSessions;
  }, [institutionId]);

  const refreshQr = useCallback(async (session, retryRateLimit = true) => {
    if (!session?.id || !institutionId) return;
    try {
      const result = await api(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(session.id)}/qr`, {
        method: "POST", body: JSON.stringify({})
      });
      setQrImage(result.challenge.qrCodeDataUrl || "");
      setQrExpiresAt(result.challenge.expiresAt || "");
      setError("");
    } catch (requestError) {
      if (requestError.code === "ATTENDANCE_QR_RATE_LIMIT" && retryRateLimit) {
        setNotice("Secure QR refresh is being synchronized…");
        if (retryTimer.current) window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => { void refreshQr(session, false); }, 8_500);
        return;
      }
      setQrImage("");
      setError(requestError.message || "Could not refresh the live attendance QR.");
    }
  }, [institutionId]);

  useEffect(() => {
    let cancelled = false;
    loadSessions().catch((requestError) => {
      if (!cancelled) setError(requestError.message || "Could not load attendance sessions.");
    });
    return () => { cancelled = true; };
  }, [loadSessions]);

  useEffect(() => {
    if (!activeSession) return undefined;
    void refreshQr(activeSession);
    const qrTimer = window.setInterval(() => { void refreshQr(activeSession); }, QR_REFRESH_MS);
    const sessionTimer = window.setInterval(() => {
      loadSessions().then((items) => {
        const latest = items.find(item => item.id === activeSession.id);
        if (!latest || latest.status !== "open") {
          setActiveSession(null); setQrImage(""); setQrExpiresAt("");
          setNotice("This attendance session has ended or expired.");
        }
      }).catch((requestError) => setError(requestError.message || "Could not refresh attendance totals."));
    }, 5_000);
    return () => {
      window.clearInterval(qrTimer);
      window.clearInterval(sessionTimer);
      if (retryTimer.current) window.clearTimeout(retryTimer.current);
      retryTimer.current = null;
    };
  }, [activeSession, loadSessions, refreshQr]);

  useEffect(() => {
    if (!qrExpiresAt) { setCountdown(0); return undefined; }
    const update = () => setCountdown(Math.max(0, Math.ceil((Date.parse(qrExpiresAt) - Date.now()) / 1000)));
    update();
    const timer = window.setInterval(update, 1_000);
    return () => window.clearInterval(timer);
  }, [qrExpiresAt]);

  async function startSession(event) {
    event.preventDefault();
    if (!institutionId || title.trim().length < 2) return;
    setBusy(true); setError(""); setNotice("");
    try {
      const result = await api(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions`, {
        method: "POST", body: JSON.stringify({ title: title.trim() })
      });
      setActiveSession(result.session);
      setQrImage("");
      setQrExpiresAt("");
      await loadSessions();
      setNotice("Attendance session started. Show this live QR to staff members.");
    } catch (requestError) {
      setError(requestError.message || "Could not start the attendance session.");
    } finally { setBusy(false); }
  }

  async function closeSession(session = activeSession) {
    if (!session?.id || !institutionId) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(session.id)}/close`, {
        method: "POST", body: JSON.stringify({})
      });
      if (activeSession?.id === session.id) {
        setActiveSession(null); setQrImage(""); setQrExpiresAt("");
      }
      await loadSessions();
      setNotice("Attendance session closed. Its QR is no longer valid.");
    } catch (requestError) {
      setError(requestError.message || "Could not close this attendance session.");
    } finally { setBusy(false); }
  }

  function showSession(session) {
    if (session.status !== "open") return;
    setActiveSession(session);
    setQrImage("");
    setQrExpiresAt("");
    setError("");
    setNotice("Preparing a fresh, short-lived attendance QR…");
  }

  async function toggleRecords(session) {
    if (records[session.id]) {
      setRecords(current => { const next = { ...current }; delete next[session.id]; return next; });
      return;
    }
    try {
      const result = await api(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(session.id)}/records`, { cache: "no-store" });
      setRecords(current => ({ ...current, [session.id]: result.records || [] }));
    } catch (requestError) {
      setError(requestError.message || "Could not load attendance records.");
    }
  }

  return <section className="panel collegeReviewPanel institutionAttendancePanel" aria-labelledby="institution-attendance-title">
    <div className="institutionAttendanceHeader">
      <div><div className="eyebrow dark">LIVE STAFF ATTENDANCE</div><h2 id="institution-attendance-title">QR attendance</h2><p className="lead">Start a supervised session on this computer. Staff scan the changing QR using SecureID on their own phones.</p></div>
      <span className="institutionAttendanceIcon" aria-hidden="true">▦</span>
    </div>

    {!activeSession && <form className="institutionAttendanceStart" onSubmit={startSession}>
      <label htmlFor="institution-attendance-title-input">Session name</label>
      <input id="institution-attendance-title-input" value={title} onChange={event => setTitle(event.target.value)} maxLength={100} minLength={2} required />
      <button className="primary" type="submit" disabled={busy || title.trim().length < 2}>{busy ? "Starting…" : "Start attendance & display QR"}</button>
    </form>}

    {activeSession && <div className="institutionAttendanceLive">
      <div className="institutionAttendanceLiveMeta"><span className="institutionAttendanceLiveDot"/> LIVE SESSION <strong>{activeSession.title}</strong></div>
      <div className="institutionAttendanceQrFrame">
        {qrImage ? <img src={qrImage} alt="Live SecureID attendance QR code" /> : <div className="institutionAttendanceQrLoading">Preparing secure QR…</div>}
      </div>
      <div className="institutionAttendanceCountdown">{countdown > 0 ? `New QR in ${countdown}s` : "Refreshing secure QR…"}</div>
      <p className="institutionAttendanceHint">This code expires automatically and refreshes before its 20-second expiry. Keep this screen visible during supervised check-in.</p>
      <div className="institutionAttendanceActions">
        <button type="button" className="secondary" onClick={() => void refreshQr(activeSession)} disabled={busy}>Refresh QR now</button>
        <button type="button" className="secondary" onClick={() => void closeSession()} disabled={busy}>End session</button>
      </div>
    </div>}

    {error && <p className="collegeAlert error" role="alert">{error}</p>}
    {notice && <p className="collegeAlert" role="status">{notice}</p>}

    <div className="institutionAttendanceHistory">
      <h3>Recent attendance sessions</h3>
      {!sessions.length ? <p className="lead">No attendance sessions have been created yet.</p> : <div className="institutionAttendanceSessionList">
        {sessions.map(session => <article className="institutionAttendanceSession" key={session.id}>
          <div><strong>{session.title}</strong><small>{formatDate(session.createdAt)} · {session.checkInCount} check-in{session.checkInCount === 1 ? "" : "s"}</small></div>
          <span className={`institutionAttendanceStatus ${session.status}`}>{session.status}</span>
          <div className="institutionAttendanceSessionActions">
            {session.status === "open" && <button type="button" className="secondary" onClick={() => void showSession(session)} disabled={busy}>Show QR</button>}
            <button type="button" className="secondary" onClick={() => void toggleRecords(session)}> {records[session.id] ? "Hide records" : "View records"}</button>
            {session.status === "open" && <button type="button" className="secondary" onClick={() => void closeSession(session)} disabled={busy}>Close</button>}
          </div>
          {records[session.id] && <ul className="institutionAttendanceRecords">{records[session.id].length ? records[session.id].map(record => <li key={record.userId}>{record.email || record.userId} <span>{formatDate(record.checkedInAt)}</span></li>) : <li>No staff check-ins recorded.</li>}</ul>}
        </article>)}
      </div>}
    </div>
    <p className="collegePrivacyNote">Only active institution managers can start or close sessions. Staff check-ins are institution-scoped, audited, and limited to one per account per session.</p>
  </section>;
}
