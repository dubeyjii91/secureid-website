import "./document-vault.css";
import "./secureid-institution-portal.css";
import { Component, lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
const DocumentVault = lazy(() => import("./DocumentVault.jsx"));
const SecurityActivity = lazy(() => import("./SecurityActivity.jsx"));
const SecuritySessions = lazy(() => import("./SecuritySessions.jsx"));
const ShareManagement = lazy(() => import("./ShareManagement.jsx"));
const IdentityProfileEditor = lazy(() => import("./ShareManagement.jsx").then((module) => ({ default: module.IdentityProfileEditor })));
const CollegeWorkspace = lazy(() => import("./CollegeWorkspace.jsx"));
const InstitutionModules = lazy(() => import("./InstitutionModules.jsx"));
const ParentPortal = lazy(() => import("./ParentPortal.jsx"));
const AccountSecurity = lazy(() => import("./AccountSecurity.jsx"));
const SecurityDashboard = lazy(() => import("./SecurityDashboard.jsx"));
const OwnerAdminDashboard = lazy(() => import("./OwnerAdminDashboard.jsx"));
const AdminDocumentVault = lazy(() => import("./AdminDocumentVault.jsx"));
const SecureShareQR = lazy(() => import("./SecureShareQR.jsx"));
const ScholarshipFinder = lazy(() => import("./ScholarshipFinder.jsx"));
import api from "./api.js";
import SmartFill from "./SmartFill.jsx";
import PublicHome from "./PublicHome.jsx";
import SecureIcon from "./SecureIcon.jsx";
import "./secureid-font-clean.css";
import "./App.css";
import "./secureid-redesign.css";
import "./secureid-polish.css";
import "./secureid-layout-fixes.css";
import "./secureid-atmosphere.css";
import "./secureid-accessibility-contrast.css";
import "./secureid-professional-spacing.css";
import "./secureid-workspace-layout.css";
import "./secureid-auth-responsive.css";
import "./secureid-professional-system.css";
const defaultShare = { name: true, age: false, dateOfBirth: false, identityId: false, verificationStatus: false, email: false, phone: false, address: false, college: false, studentId: false, governmentId: false };
const defaultWallet = { risk: 18, locked: false, shareData: defaultShare };
const shareClaimLabels = { name: "Name", age: "Age", dateOfBirth: "Date of birth", address: "Address", email: "Email", phone: "Phone number", identityId: "Identity ID", college: "College / institution", studentId: "Student ID", governmentId: "Government ID", verificationStatus: "Verification status", institutionCredential: "Institution-issued credential" };

function WelcomeSplash({ onClose }) {
  return <div className="welcomeSplash" role="dialog" aria-label="Welcome to SecureID">
    <div className="welcomeGlow" />
    <div className="welcomeCard">
      <img className="welcomeGif" src="/secureid-welcome.svg" alt="SecureID security animation" />
      <div className="eyebrow">SECUREID</div>
      <h2>Welcome to SecureID! ✨</h2>
      <p>Well wishes for a safer digital identity journey — private, secure and always in your control.</p>
      <section className="mfaChoices" aria-label="SecureID verification methods">
        <h3>🔐 Verification options</h3>
        <div className="mfaChoice active"><span className="mfaChoiceIcon">✉️</span><span><strong>Email OTP</strong><small>Available now · Gmail addresses work too</small></span><b>✓</b></div>
        <div className="mfaChoice"><span className="mfaChoiceIcon">📱</span><span><strong>Phone / SMS OTP</strong><small>Requires SMS provider setup</small></span><small className="mfaUnavailable">Not enabled</small></div>
        <div className="mfaChoice"><span className="mfaChoiceIcon"></span><span><strong>Apple / Google sign-in</strong><small>Separate identity-provider setup required</small></span><small className="mfaUnavailable">Not enabled</small></div>
        <p className="mfaNote">After signing in, SecureID asks for an email verification code. The website can be opened on iPhone, iPad, Android and desktop; native app-store launch still needs an app build.</p>
      </section>
      <button className="primary" onClick={onClose}>Continue securely</button>
    </div>
  </div>;
}


function InstallSecureIDButton() {
  const [installPrompt, setInstallPrompt] = useState(null);
  const [installed, setInstalled] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const standalone = window.matchMedia?.("(display-mode: standalone)").matches || window.navigator.standalone === true;
    setInstalled(Boolean(standalone));
    const onBeforeInstall = (event) => {
      event.preventDefault();
      setInstallPrompt(event);
    };
    const onInstalled = () => {
      setInstalled(true);
      setInstallPrompt(null);
      setMessage("SecureID is installed on this device.");
    };
    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  const install = async () => {
    if (!installPrompt) {
      setMessage("Open your browser menu and choose Install app or Add to Home Screen.");
      return;
    }
    try {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      setMessage(choice?.outcome === "accepted"
        ? "SecureID installation started."
        : "Installation was cancelled. You can install SecureID later from the browser menu.");
    } catch {
      setMessage("Use your browser menu to install SecureID or add it to your Home Screen.");
    } finally {
      setInstallPrompt(null);
    }
  };

  return <div className="installAppWrap">
    <button type="button" className="installAppButton" onClick={install} disabled={installed}>
      {installed ? "✓ App installed" : "⬇ Install app"}
    </button>
    {message && <span className="installAppMessage" role="status">{message}</span>}
  </div>;
}

function FunctionVisual({ label }) {
  const icon = /identity/i.test(label) ? "id" : /sharing/i.test(label) ? "share" : /safety|phishing/i.test(label) ? "scan" : /privacy/i.test(label) ? "shield" : /responsible use/i.test(label) ? "clipboard" : /emergency/i.test(label) ? "lock" : /document/i.test(label) ? "files" : "shield";
  return <div className="functionVisual" aria-label={label}><SecureIcon name={icon} size={52} className="secureIconLarge" /></div>;
}

const navItems = [
  ["dashboard", "Dashboard", "grid"],
  ["admin", "Owner / Admin", "shield"],
  ["admin-documents", "All user documents", "files"],
  ["identity", "My identity", "id"],
  ["documents", "Document vault", "files"],
  ["scholarships", "Scholarship finder", "graduation"],
  ["share", "Share ID", "share"],
  ["safety", "Safety check", "scan"],
  ["lock", "Emergency lock/unlock", "lock"],
  ["activity", "Security activity", "activity"],
  ["sessions", "Active sessions", "monitor"],
  ["shares", "Share management", "share"],
  ["college", "School / College Management", "school"],
  ["parent", "Parent Portal", "users"],
  ["account", "Account security", "settings"],
  ["legal", "Privacy & Terms", "clipboard"],
];

function App() {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [sessionUser, setSessionUser] = useState("");
  const [sessionRole, setSessionRole] = useState("user");
  const [institutionAdminContext, setInstitutionAdminContext] = useState(null);
  const [institutionAdminCheck, setInstitutionAdminCheck] = useState(false);
  const [institutionAccessCheckError, setInstitutionAccessCheckError] = useState("");
  const [wallet, setWallet] = useState(defaultWallet);
  const [authMode, setAuthMode] = useState("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authMessage, setAuthMessage] = useState("");
  const [authLoading, setAuthLoading] = useState(false);
  const [page, setPage] = useState(() => new URLSearchParams(window.location.search).get("page") === "college" ? "college" : "dashboard");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaVerified, setMfaVerified] = useState(false);
  const [otp, setOtp] = useState("");
  const [mfaRecoveryMode, setMfaRecoveryMode] = useState(false);
  const [challengeId, setChallengeId] = useState("");
  const [mfaMessage, setMfaMessage] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);
  const [trustDevice, setTrustDevice] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(0);
  const [phishingUrl, setPhishingUrl] = useState("");
  const [phishingResult, setPhishingResult] = useState(null);
  const [shareToken, setShareToken] = useState("");
  const [shareExpiresAt, setShareExpiresAt] = useState("");
  const [shareRemaining, setShareRemaining] = useState("");
  const [shareContext, setShareContext] = useState("");
  const [issuedCredentials, setIssuedCredentials] = useState([]);
  const [selectedCredentialId, setSelectedCredentialId] = useState("");
  const [publicShare, setPublicShare] = useState(null);
  const [publicDocumentShare, setPublicDocumentShare] = useState(null);
  const [busyAction, setBusyAction] = useState("");
  const [verificationPending, setVerificationPending] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState("");
  const [recoveryMode, setRecoveryMode] = useState("");
  const [recoveryMessage, setRecoveryMessage] = useState("");
  const [recoveryLoading, setRecoveryLoading] = useState(false);
  const [resetToken, setResetToken] = useState("");
  const [resetPassword, setResetPassword] = useState("");
  const [resetPasswordConfirm, setResetPasswordConfirm] = useState("");
  const [showWelcome, setShowWelcome] = useState(true);
  const [textScale, setTextScale] = useState(100);
  const [proofCategory, setProofCategory] = useState("student_id");
  const [proofFile, setProofFile] = useState(null);
  const [proofStatus, setProofStatus] = useState(null);
  const [proofBusy, setProofBusy] = useState(false);
  const [proofMessage, setProofMessage] = useState("");

  useEffect(() => {
    document.documentElement.style.fontSize = `${textScale}%`;
    return () => { document.documentElement.style.fontSize = ""; };
  }, [textScale]);

  const riskState = useMemo(() => {
    if (wallet.locked) return { label: "Action needed", tone: "danger", detail: "Your wallet is locked." };
    if (wallet.risk >= 70) return { label: "Action needed", tone: "danger", detail: "Review recent activity and verify MFA." };
    if (wallet.risk >= 40) return { label: "Review recommended", tone: "warning", detail: "Some activity may need your attention." };
    return { label: "Protected", tone: "success", detail: "No immediate action is required." };
  }, [wallet]);

  useEffect(() => {
    const navigate=(event)=>{ if(event.detail) setPage(event.detail); };
    window.addEventListener("secureid:navigate",navigate);
    return()=>window.removeEventListener("secureid:navigate",navigate);
  }, []);

  // Keep a stable, bookmarkable owner entry point. The API still enforces
  // authentication, MFA and OWNER_EMAIL; this route never grants privileges.
  useEffect(() => {
    const syncOwnerRoute = () => {
      const pathname = window.location.pathname.replace(/\/+$/, "") || "/";
      if (pathname === "/admin" || pathname === "/owner") setPage("admin");
      else if (pathname === "/") setPage("dashboard");
    };
    syncOwnerRoute();
    window.addEventListener("popstate", syncOwnerRoute);
    return () => window.removeEventListener("popstate", syncOwnerRoute);
  }, []);

  useEffect(() => {
    if (resendCooldown <= 0) return undefined;
    const timer = window.setTimeout(() => setResendCooldown((value) => Math.max(0, value - 1)), 1000);
    return () => window.clearTimeout(timer);
  }, [resendCooldown]);

  useEffect(() => {
    if (!shareExpiresAt) { setShareRemaining(""); return undefined; }
    const tick=()=>{ const ms=Date.parse(shareExpiresAt)-Date.now(); if(ms<=0){setShareRemaining("Expired");return;} const s=Math.floor(ms/1000); setShareRemaining(`Expires in ${Math.floor(s/60)}:${String(s%60).padStart(2,"0")}`); };
    tick(); const id=window.setInterval(tick,1000); return()=>window.clearInterval(id);
  }, [shareExpiresAt]);

  const applySession = useCallback((result) => {
    setIsAuthenticated(true);
    setSessionUser(result.user.email);
    setSessionRole(result.user.role === "owner" ? "owner" : "user");
    setMfaVerified(Boolean(result.user.mfaVerified));
    setMfaRequired(!result.user.mfaVerified);
    if (result.wallet) setWallet(result.wallet);
  }, []);

  const requestOtp = useCallback(async () => {
    setMfaLoading(true);
    setChallengeId("");
    setOtp("");
    setMfaMessage("Sending a verification code…");
    try {
      const result = await api("/api/mfa/challenge", { method: "POST" });
      setChallengeId(result.challengeId);
      setResendCooldown(result.resendAvailableIn || 60);
      setMfaMessage("The email provider accepted the request. Check Inbox, Spam, and Promotions; delivery can take a short time.");
    } catch (error) {
      if (error.retryAfter) setResendCooldown(error.retryAfter);
      setMfaMessage(error.code === "EMAIL_DELIVERY_FAILED"
        ? `${error.message}${error.requestId ? ` Support reference: ${error.requestId}.` : ""}`
        : error.message);
    } finally {
      setMfaLoading(false);
    }
  }, []);

  // SECUREID_QUERY_HANDLERS
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const verifyToken = params.get("verify_email");
    const passwordToken = params.get("reset_password");

    if (verifyToken) {
      setVerificationPending(true);
      setVerificationMessage("Verifying your email address…");
      api(`/api/auth/verify-email?token=${encodeURIComponent(verifyToken)}`)
        .then((result) => {
          setVerificationMessage(result.message || "Your email has been verified. You can sign in now.");
          setAuthMode("login");
        })
        .catch((error) => {
          setVerificationMessage(error.message || "Email verification failed.");
        })
        .finally(() => {
          setVerificationPending(false);
          window.history.replaceState({}, document.title, window.location.pathname);
        });
    }

    if (passwordToken) {
      setResetToken(passwordToken);
      setRecoveryMode("reset");
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  useEffect(() => {
    const documentMatch = window.location.pathname.match(/^\/document-share\/([A-Za-z0-9_-]{30,100})$/);
    if (documentMatch) {
      setSessionLoading(true);
      fetch("/api/document-share/" + documentMatch[1], { credentials: "omit" })
        .then(async (response) => {
          const contentType = response.headers.get("content-type") || "";
          if (!response.ok) {
            const data = contentType.includes("application/json") ? await response.json().catch(() => ({})) : {};
            throw new Error(data.message || "This secure document share is no longer available.");
          }
          const blob = await response.blob();
          const url = URL.createObjectURL(blob);
          setPublicDocumentShare({ success: true, url, mimeType: blob.type || contentType || "application/octet-stream", name: "Shared SecureID document", purpose: response.headers.get("X-SecureID-Share-Reason") || "" });
        })
        .catch((error) => setPublicDocumentShare({ success: false, message: error.message }))
        .finally(() => setSessionLoading(false));
      return;
    }

    const match = window.location.pathname.match(/^\/share\/([A-Za-z0-9_-]{30,100})$/);
    if (match) {
      api("/api/share/" + match[1])
        .then((result) => setPublicShare(result))
        .catch((error) => setPublicShare({ success: false, message: error.message }))
        .finally(() => setSessionLoading(false));
      return;
    }

    api("/api/auth/session")
      .then(async (result) => {
        applySession(result);
        if (!result.user.mfaVerified) await requestOtp();
      })
      .catch(() => {})
      .finally(() => setSessionLoading(false));
  }, [applySession, requestOtp]);

  useEffect(() => {
    if (!isAuthenticated) {
      setIssuedCredentials([]);
      setSelectedCredentialId("");
      return;
    }
    if (page !== "share" || !mfaVerified) {
      setIssuedCredentials([]);
      setSelectedCredentialId("");
      return;
    }
    let active = true;
    api("/api/identity/issued-credentials")
      .then((result) => { if (active) setIssuedCredentials(result.credentials || []); })
      .catch(() => { if (active) setIssuedCredentials([]); });
    return () => { active = false; };
  }, [isAuthenticated, page, mfaVerified]);

  useEffect(() => {
    if (!isAuthenticated || !mfaVerified || sessionRole === "owner") {
      setInstitutionAdminContext(null);
      setInstitutionAdminCheck(false);
      setInstitutionAccessCheckError("");
      return undefined;
    }
    let active = true;
    setInstitutionAccessCheckError("");
    setInstitutionAdminCheck(true);
    api("/api/institutions/memberships", { cache: "no-store" })
      .then((result) => {
        if (!active) return;
        const institution = (result.memberships || []).find((item) => item.status === "active" && item.role === "institution_admin");
        setInstitutionAdminContext(institution || null);
      })
      .catch((error) => {
        if (active) {
          setInstitutionAdminContext(null);
          setInstitutionAccessCheckError(error.message || "We couldn't confirm your institution access.");
        }
      })
      .finally(() => { if (active) setInstitutionAdminCheck(false); });
    return () => { active = false; };
  }, [isAuthenticated, mfaVerified, sessionRole]);

  const submitAuth = async (event) => {
    event.preventDefault();
    if (authLoading) return;

    setAuthLoading(true);
    setAuthMessage("");

    try {
      const result = await api(`/api/auth/${authMode}`, {
        method: "POST",
        body: JSON.stringify({ email: authEmail, password: authPassword }),
      });

      setAuthPassword("");

      if (authMode === "register") {
        setVerificationMessage(result.message || "Account created. Check your email to verify your address before signing in.");
        setAuthMessage("");
        setAuthMode("login");
        return;
      }

      applySession({ ...result, wallet: result.wallet || defaultWallet });
      setWallet(result.wallet || defaultWallet);
      await requestOtp();
    } catch (error) {
      if (error.status === 403 && error.message) {
        setVerificationMessage(error.message);
      }
      setAuthMessage(error.message);
    } finally {
      setAuthLoading(false);
    }
  };

  const resendVerification = async () => {
    if (!authEmail || recoveryLoading) return;

    setRecoveryLoading(true);
    setRecoveryMessage("");

    try {
      const result = await api("/api/auth/resend-verification", {
        method: "POST",
        body: JSON.stringify({ email: authEmail }),
      });
      setRecoveryMessage(result.message || "Verification email sent.");
    } catch (error) {
      setRecoveryMessage(error.message);
    } finally {
      setRecoveryLoading(false);
    }
  };

  const forgotPassword = async (event) => {
    event.preventDefault();
    if (!authEmail || recoveryLoading) return;

    setRecoveryLoading(true);
    setRecoveryMessage("");

    try {
      const result = await api("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: authEmail }),
      });
      setRecoveryMessage(result.message || "If the account exists, a reset email has been sent.");
    } catch (error) {
      setRecoveryMessage(error.message);
    } finally {
      setRecoveryLoading(false);
    }
  };

  const submitResetPassword = async (event) => {
    event.preventDefault();

    if (recoveryLoading || !resetToken) return;

    if (resetPassword.length < 12) {
      setRecoveryMessage("Password must be at least 12 characters.");
      return;
    }

    if (resetPassword !== resetPasswordConfirm) {
      setRecoveryMessage("Passwords do not match.");
      return;
    }

    setRecoveryLoading(true);
    setRecoveryMessage("");

    try {
      const result = await api("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({
          token: resetToken,
          password: resetPassword,
        }),
      });

      setRecoveryMessage(result.message || "Password reset successfully. You can sign in now.");
      setResetPassword("");
      setResetPasswordConfirm("");
      setResetToken("");
      setRecoveryMode("");
      setAuthMode("login");
    } catch (error) {
      setRecoveryMessage(error.message);
    } finally {
      setRecoveryLoading(false);
    }
  };

  const verifyOtp = async (event) => {
    event.preventDefault();
    const validRecovery = mfaRecoveryMode && /^[A-Za-z0-9-]{16,24}$/.test(otp);
    if ((!mfaRecoveryMode && (otp.length !== 6 || !challengeId)) || (mfaRecoveryMode && !validRecovery) || mfaLoading) return;
    setMfaLoading(true);
    setMfaMessage(mfaRecoveryMode ? "Verifying recovery code…" : "Verifying your code…");
    try {
      const result = await api("/api/mfa/verify", { method: "POST", body: JSON.stringify({ challengeId: mfaRecoveryMode ? "" : challengeId, code: otp, trustDevice: !mfaRecoveryMode && trustDevice }) });
      setMfaVerified(true);
      setMfaRequired(false);
      setChallengeId("");
      setOtp("");
      setMfaRecoveryMode(false);
      setTrustDevice(false);
      setMfaMessage(result.message);
    } catch (error) {
      if (error.status === 410) setChallengeId("");
      setMfaMessage(error.message);
    } finally {
      setMfaLoading(false);
    }
  };

  const signOut = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setIsAuthenticated(false);
    setSessionUser("");
    setSessionRole("user");
    setInstitutionAdminContext(null);
    setInstitutionAccessCheckError("");
    setWallet(defaultWallet);
    setAuthEmail("");
    setAuthPassword("");
    setMfaRequired(false);
    setMfaVerified(false);
    setChallengeId("");
    setOtp("");
    setMfaRecoveryMode(false);
  };

  const toggleLock = async () => {
    setBusyAction("lock");
    try {
      const result = await api("/api/wallet/lock", { method: "POST", body: JSON.stringify({ locked: !wallet.locked }) });
      setWallet(result.wallet);
    } catch (error) {
      setMfaMessage(error.message);
    } finally {
      setBusyAction("");
    }
  };

  const toggleShareData = (field) => {
    setWallet((current) => ({ ...current, shareData: { ...current.shareData, [field]: !current.shareData[field] } }));
    setShareToken("");
  };

  // Student/college preset: disclose only the claims commonly needed for a
  // student-status check. This is a convenience preset, not institutional verification.
  const applyCollegeVerificationPreset = () => {
    const allowedClaims = new Set(["name", "college", "studentId", "verificationStatus"]);
    setWallet((current) => ({
      ...current,
      shareData: Object.fromEntries(
        Object.keys(current.shareData).map((key) => [key, allowedClaims.has(key)])
      ),
    }));
    setShareContext("College / institution verification");
    setShareToken("");
    setShareExpiresAt("");
    setMfaMessage("College verification preset applied. Review the selected claims before creating a link.");
  };

  useEffect(() => {
    if (page !== "share" || !isAuthenticated || !mfaVerified) return;
    let active = true;
    api("/api/identity/verification-status")
      .then((result) => { if (active) setProofStatus(result); })
      .catch((error) => { if (active) setProofMessage(error.message); });
    return () => { active = false; };
  }, [page, isAuthenticated, mfaVerified]);

  const submitIdentityProof = async (event) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    if (!proofFile || !mfaVerified || wallet.locked) return;
    setProofBusy(true);
    setProofMessage("");
    try {
      const form = new FormData();
      form.append("category", proofCategory);
      form.append("document", proofFile);
      const result = await api("/api/identity/proof", { method: "POST", body: form });
      setProofFile(null);
      formElement.reset();
      setProofMessage("Proof uploaded securely. It is submitted for review, not independently verified.");
      const status = await api("/api/identity/verification-status");
      setProofStatus(status);
    } catch (error) {
      setProofMessage(error.message || "Proof upload failed.");
    } finally {
      setProofBusy(false);
    }
  };

  const generateSecureShare = async () => {
    const sensitiveClaims = [
      ["dateOfBirth", "Date of birth"],
      ["address", "Address"],
      ["email", "Email"],
      ["phone", "Phone number"],
      ["identityId", "Identity ID"],
      ["governmentId", "Masked government ID"],
    ].filter(([key]) => wallet.shareData[key]).map(([, label]) => label);
    if (selectedCredentialId) sensitiveClaims.push("Institution-issued credential");
    if (sensitiveClaims.length) {
      const confirmed = window.confirm(
        `Privacy check: you selected sensitive information: ${sensitiveClaims.join(", ")}.\n\nOnly continue if the recipient needs these details and you trust them. The share link can be forwarded until it expires or you revoke it. Create this share?`
      );
      if (!confirmed) {
        setMfaMessage("Share cancelled. Review your selected claims before creating a link.");
        return;
      }
    }
    setBusyAction("share");
    try {
      const result = await api("/api/wallet/share", { method: "POST", body: JSON.stringify({ ...wallet.shareData, contextLabel: shareContext, share_reason: shareContext, ...(selectedCredentialId ? { institutionCredentialId: selectedCredentialId } : {}) }) });
      setWallet(result.wallet);
      setShareToken(result.shareToken);
      setShareExpiresAt(result.shareExpiresAt || "");
    } catch (error) {
      setMfaMessage(error.message);
    } finally {
      setBusyAction("");
    }
  };

  const shareSecureLink = async () => {
    if (!shareToken) return;
    const link = new URL("/share/" + shareToken, window.location.origin).toString();
    try {
      if (navigator.share) {
        await navigator.share({ title: "SecureID secure share", text: "SecureID identity share", url: link });
        setMfaMessage("Secure share opened in your device share menu.");
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(link);
        setMfaMessage("Secure share link copied. Paste it into WhatsApp, email, SMS, or another app.");
      }
    } catch (error) {
      if (error?.name !== "AbortError") setMfaMessage("Could not open the share menu. Use Copy secure link instead.");
    }
  };

  const copySecureLink = async () => {
    if (!shareToken) return;
    const link = new URL("/share/" + shareToken, window.location.origin).toString();
    try {
      await navigator.clipboard.writeText(link);
      setMfaMessage("Secure share link copied. Paste it into WhatsApp, email, SMS, or another app.");
    } catch {
      setMfaMessage("Copy failed. Select the link manually and copy it.");
    }
  };

  const revokeSecureShares = async () => {
    setBusyAction("revoke");
    try {
      await api("/api/wallet/share/revoke", { method: "POST" });
      setShareToken("");
      setShareExpiresAt("");
      setMfaMessage("All active secure shares have been revoked.");
    } catch (error) {
      setMfaMessage(error.message);
    } finally {
      setBusyAction("");
    }
  };

  const scanPhishingUrl = async () => {
    const value = phishingUrl.trim();
    if (!value) return setPhishingResult({ level: "invalid", score: 100, host: "", summary: "Enter a website address to check.", checks: [], recommendation: "Paste a full address, for example https://example.com." });
    try {
      if (/^(javascript|data|file|vbscript):/i.test(value)) throw new Error("Unsupported address scheme");
      const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
      const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
      const labels = hostname.split(".");
      if (!hostname || !hostname.includes(".") || labels.some((label) => !label || label.length > 63)) throw new Error("Invalid domain");
      const checks = [];
      let score = 0;
      const add = (label, detail, severity, points = 0) => { checks.push({ label, detail, severity }); score += points; };
      const ipv4 = /^(?:\d{1,3}\.){3}\d{1,3}$/.test(hostname);
      const shorteners = /^(bit\.ly|tinyurl\.com|t\.co|is\.gd|cutt\.ly|rb\.gy|ow\.ly|shorturl\.at)$/i;
      const baitWords = /(^|[-.])(login|log-in|verify|verification|secure|security|wallet|password|account|update|support|bonus|claim|kyc|otp|signin|sign-in)([-.]|$)/i;
      const brandWords = /(^|[-.])(secureid|google|microsoft|apple|amazon|paypal|instagram|facebook|whatsapp|aadhaar|uidai|incometax)([-.]|$)/i;
      const officialDomains = /(?:^|\.)(?:google\.com|microsoft\.com|apple\.com|amazon\.com|paypal\.com|instagram\.com|facebook\.com|whatsapp\.com|uidai\.gov\.in|incometax\.gov\.in)$/i;
      if (url.protocol !== "https:") add("Connection is not HTTPS", "The address uses HTTP, so traffic may not be protected in transit.", "high", 30);
      else add("HTTPS is enabled", "HTTPS protects the connection but does not prove the site is trustworthy.", "good");
      if (url.username || url.password) add("Embedded credentials", "Text before the host can disguise the real destination.", "high", 30);
      else add("No embedded credentials", "No username or password is embedded in the address.", "good");
      if (hostname.includes("xn--")) add("Encoded international domain", "Punycode can be used in lookalike domains. Inspect the spelling carefully.", "high", 25);
      else add("Domain character check", "No punycode marker was found; similar-looking letters can still be used.", "good");
      if (ipv4 || hostname === "localhost" || hostname.endsWith(".local")) add("IP or local host", "This is unusual for a public sign-in page; verify the destination independently.", "medium", 20);
      else add("Public domain format", "The address uses a public-looking domain name.", "good");
      if (labels.length >= 5) add("Many subdomains", `The address contains ${labels.length - 2} subdomain label(s), making the registered domain harder to spot.`, "medium", 15);
      else add("Subdomain complexity", "The subdomain count is not unusually high.", "good");
      if (baitWords.test(hostname)) add("Sensitive-action words", "Words such as login, verify, account or OTP can be used in phishing links.", "medium", 15);
      else add("Common bait-word check", "No common sign-in or account-bait words were detected in the hostname.", "good");
      if (brandWords.test(hostname) && !officialDomains.test(hostname)) add("Brand-name pattern", "A familiar service or government name appears in the hostname. Verify the exact official domain.", "high", 25);
      else add("Brand impersonation pattern", "No obvious brand-name bait pattern was detected. This is not a live reputation check.", "good");
      if (shorteners.test(hostname)) add("Link shortener", "The final destination is hidden. Avoid signing in through unexpected shortened links.", "medium", 15);
      else add("Short-link check", "The hostname is not a common shortener checked by this tool.", "good");
      if (url.port && !["443", "80"].includes(url.port)) add("Unusual port", `The URL uses port ${url.port}, which is uncommon for normal public websites.`, "medium", 10);
      else add("Port check", "No unusual explicit port was detected.", "good");
      if (url.search.length > 180 || /(?:password|passwd|token|otp|secret|api[_-]?key)=/i.test(url.search)) add("Long or sensitive-looking parameters", "The link may contain sensitive-looking query values. Avoid sharing it publicly.", "medium", 10);
      else add("URL parameter check", "No obvious sensitive parameter names were detected.", "good");
      score = Math.min(100, score);
      const level = score >= 45 ? "high" : score >= 20 ? "medium" : "low";
      const summary = level === "high" ? "Multiple warning signs were found. Do not enter passwords, payment details or OTPs unless you independently verify this site." : level === "medium" ? "Some warning signs need review. Verify the exact domain through an official source before signing in." : "Few obvious URL warning signs were found. This does NOT mean the website is confirmed safe.";
      const recommendation = level === "high" ? "Close the page if the link was unexpected. Open the organisation's official website by typing its known address yourself." : level === "medium" ? "Compare the registered domain character by character and avoid unsolicited links." : "Check the domain and reputation independently; never share OTPs or passwords based only on this result.";
      setPhishingResult({ level, score, host: hostname, summary, checks, recommendation, liveCheck: { status: "checking", message: "Checking this URL against the configured live threat-intelligence provider…" }, limitations: "URL heuristics and reputation databases cannot guarantee safety. Treat unexpected links cautiously." });
      try {
        const response = await fetch(`/api/security/url-reputation?url=${encodeURIComponent(url.href)}`, { credentials: "same-origin", headers: { Accept: "application/json" } });
        const live = await response.json();
        setPhishingResult((current) => current?.host === hostname ? {
          ...current,
          liveCheck: {
            status: live.status || "provider_error",
            provider: live.provider || "Live reputation",
            message: live.message || "Live reputation result is unavailable.",
            threats: Array.isArray(live.threats) ? live.threats : [],
            checkedAt: live.checkedAt || null
          },
          ...(live.status === "threat_found" ? {
            level: "high",
            score: 100,
            summary: "LIVE THREAT WARNING: the threat-intelligence provider flagged this URL. Do not open it or enter information.",
            recommendation: "Close this page and use the organisation's official website typed directly into the address bar."
          } : {})
        } : current);
      } catch {
        setPhishingResult((current) => current?.host === hostname ? {
          ...current,
          liveCheck: { status: "provider_error", message: "Live reputation check could not be reached. This is not a clean bill of health." }
        } : current);
      }
    } catch {
      setPhishingResult({ level: "invalid", score: 100, host: "", summary: "This address could not be parsed as a valid web address.", checks: [], recommendation: "Enter a domain such as example.com or a full https:// address." });
    }
  };

  if (sessionLoading) return <div className="loadingPage"><div className="spinner" /><span>Loading SecureID share…</span></div>;

  if (publicDocumentShare) {
    if (!publicDocumentShare.success) return <div className="authShell"><div className="authBrand"><span className="shield">S</span><span>SecureID</span></div><section className="authCard"><div className="eyebrow">SECURE DOCUMENT SHARE</div><h1>Document unavailable</h1><p>{publicDocumentShare.message || "This secure document share has expired or was revoked."}</p><a className="textButton" href="/">Open SecureID</a></section></div>;
    const mime = publicDocumentShare.mimeType || "";
    return <div className="authShell"><div className="authBrand"><span className="shield">S</span><span>SecureID</span></div><section className="authCard publicDocumentCard"><div className="eyebrow">SECURE DOCUMENT SHARE</div><h1>Shared document</h1><p>This document was shared through a time-limited SecureID link.</p>{publicDocumentShare.purpose && <div className="shareContextPublic"><strong>Share purpose</strong><span>{publicDocumentShare.purpose}</span></div>}{mime === "application/pdf" ? <iframe className="sharedDocumentFrame" src={publicDocumentShare.url} title="Shared SecureID document" /> : mime.startsWith("image/") ? <img className="sharedDocumentImage" src={publicDocumentShare.url} alt="Shared SecureID document" /> : <a className="primary" href={publicDocumentShare.url} target="_blank" rel="noreferrer">Open document</a>}<a className="textButton" href="/">Open SecureID</a></section></div>;
  }

  if (publicShare) {
    if (!publicShare.success) return <div className="authShell"><div className="authBrand"><span className="shield">S</span><span>SecureID</span></div><section className="authCard"><div className="eyebrow">SECURE SHARE</div><h1>Share unavailable</h1><p>{publicShare.message || "This secure share is no longer available."}</p><a className="textButton" href="/">Open SecureID</a></section></div>;
    const claims = publicShare.claims || {};
    const hasClaims = Object.values(claims).some((value) => String(value ?? "").trim() !== "");
    return <div className="authShell"><div className="authBrand"><span className="shield">S</span><span>SecureID</span></div><section className="authCard">
      <div className="eyebrow">SECURE SHARE</div><h1>Shared identity & credential</h1>
      {publicShare.verificationBadge?.verified && <div className="verificationBadge" title="This badge applies to the secure share session, not to the identity claims."><span>✓</span><div><strong>{publicShare.verificationBadge.label || "SecureID Verified Share"}</strong><small>{publicShare.verificationBadge.assurance || "MFA-authenticated at creation"}</small></div></div>}
      <p>This page contains only the identity claims and institution credential selected by the account owner.</p>
      {publicShare.contextLabel && <div className="shareContextPublic"><strong>Share purpose</strong><span>{publicShare.contextLabel}</span></div>}
      {publicShare.credentialVerification && <div className={`verificationBadge ${publicShare.credentialVerification.verified ? "credentialVerified" : "credentialInactive"}`}><span>{publicShare.credentialVerification.verified ? "✓" : "!"}</span><div><strong>{publicShare.credentialVerification.label}</strong><small>{publicShare.credentialVerification.assurance}</small></div></div>}
      {publicShare.institutionCredential && <section className="institutionCredentialPublic">
        <div className="eyebrow">INSTITUTION-ISSUED CREDENTIAL</div>
        <h2>{publicShare.institutionCredential.institutionName}</h2>
        <div className="sharePublicGrid">
          <div className="sharePublicItem"><span>Credential type</span><strong>{publicShare.institutionCredential.certificateType.replaceAll("_"," ")}</strong></div>
          <div className="sharePublicItem"><span>Serial number</span><strong>{publicShare.institutionCredential.serialNumber}</strong></div>
          <div className="sharePublicItem"><span>Student name</span><strong>{publicShare.institutionCredential.studentName}</strong></div>
          <div className="sharePublicItem"><span>Student number</span><strong>{publicShare.institutionCredential.studentNumber}</strong></div>
          <div className="sharePublicItem"><span>Purpose</span><strong>{publicShare.institutionCredential.purpose}</strong></div>
          <div className="sharePublicItem"><span>Issued</span><strong>{new Date(publicShare.institutionCredential.issuedAt).toLocaleDateString()}</strong></div>
        </div>
      </section>}
      {hasClaims && <div className="sharePublicGrid">{Object.entries(claims).filter(([, value]) => String(value ?? "").trim() !== "").map(([key,value]) => <div className="sharePublicItem" key={key}><span>{shareClaimLabels[key] || key.replace(/([A-Z])/g, " $1").replace(/^./, (m) => m.toUpperCase())}</span><strong>{String(value)}</strong></div>)}</div>}
      {!hasClaims && !publicShare.institutionCredential && !publicShare.credentialVerification && <div className="sharePublicEmpty" role="status"><strong>No identity details were included in this share.</strong><span>Ask the account owner to select identity claims or an active institution credential.</span></div>}
      <p className="shareExpiry">Expires {publicShare.expiresAt ? new Date(publicShare.expiresAt).toLocaleString() : "soon"}.</p>
      <a className="textButton" href="/">Open SecureID</a>
    </section></div>;
  }

  if (!isAuthenticated && !verificationPending && !recoveryMode && page !== "legal") {
    return <PublicHome
      onLogin={() => { setAuthMode("login"); setAuthMessage(""); setPage("login"); }}
      onRegister={() => { setAuthMode("register"); setAuthMessage(""); setPage("login"); }}
      onLegal={() => setPage("legal")}
    />;
  }

  if (!isAuthenticated && page === "legal") {
    return <div className="authShell"><div className="authBrand"><span className="shield">S</span><span>SecureID</span></div><section className="authCard legalPublic legalCombined"><div className="eyebrow">PRIVACY CENTER · TERMS & RESPONSIBLE USE</div><h1>Privacy notice & Service-use summary</h1><section><h2>Privacy notice</h2><p>SecureID processes account email, authentication/MFA and session metadata, identity profile fields, uploaded documents, share records, and security activity as needed to operate the wallet and protect accounts.</p><p>When you create a share, the claims you select are available to someone with the link until the share expires or is revoked. Check the selected claims and share links only with the intended recipient.</p><p>Before using real documents, the service operator should publish complete retention periods, provider details, a verified privacy contact, backup/restore practices, and incident-response information.</p></section><section><h2>Service-use summary</h2><p>Use a unique password, keep MFA and recovery codes private, and sign out on devices you do not control.</p><p>Upload only documents you have the right to store and share. Review every selected identity claim before generating a link.</p><p>Website checks and verification indicators do not guarantee that a website, recipient, document, or external decision is safe or officially accepted.</p><p>The service operator must review and publish complete legal terms, operator identity, contact details, dispute process, and governing law before launch.</p></section><button className="textButton" type="button" onClick={() => setPage("login")}>Back to sign in</button></section></div>;
  }
  if (!isAuthenticated) {
    if (verificationPending) {
      return (
        <div className="authShell">
          <div className="authBrand"><span className="shield">S</span><span>SecureID</span></div>
          <section className="authCard">
            <div className="eyebrow">EMAIL VERIFICATION</div>
            <h1>Verify your email</h1>
            <p>We're confirming your SecureID email address.</p>
            <div className="authMessage">{verificationMessage}</div>
          </section>
        </div>
      );
    }

    if (recoveryMode === "reset") {
      return (
        <div className="authShell">
          <div className="authBrand"><span className="shield">S</span><span>SecureID</span></div>
          <section className="authCard">
            <div className="eyebrow">ACCOUNT RECOVERY</div>
            <h1>Set a new password</h1>
            <p>Create a new password for your SecureID account.</p>

            <form onSubmit={submitResetPassword}>
              <label>New password
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={72}
                  autoComplete="new-password"
                  value={resetPassword}
                  onChange={(e) => setResetPassword(e.target.value)}
                />
              </label>

              <label>Confirm password
                <input
                  type="password"
                  required
                  minLength={12}
                  maxLength={72}
                  autoComplete="new-password"
                  value={resetPasswordConfirm}
                  onChange={(e) => setResetPasswordConfirm(e.target.value)}
                />
              </label>

              <button className="primary full" disabled={recoveryLoading}>
                {recoveryLoading ? "Updating…" : "Update password"}
              </button>
            </form>

            <div className="authMessage">{recoveryMessage}</div>
            <button className="textButton" onClick={() => {
              setRecoveryMode("");
              setRecoveryMessage("");
            }}>
              Back to sign in
            </button>
          </section>
        </div>
      );
    }

    if (recoveryMode === "forgot") {
      return (
        <div className="authShell">
          <div className="authBrand"><span className="shield">S</span><span>SecureID</span></div>
          <section className="authCard">
            <div className="eyebrow">ACCOUNT RECOVERY</div>
            <h1>Forgot your password?</h1>
            <p>Enter your account email and we'll send a secure password reset link.</p>

            <form onSubmit={forgotPassword}>
              <label>Email address
                <input
                  type="email"
                  required
                  maxLength={254}
                  autoComplete="email"
                  value={authEmail}
                  onChange={(e) => setAuthEmail(e.target.value)}
                />
              </label>

              <button className="primary full" disabled={recoveryLoading}>
                {recoveryLoading ? "Sending…" : "Send reset link"}
              </button>
            </form>

            <div className="authMessage">{recoveryMessage}</div>

            <button className="textButton" onClick={() => {
              setRecoveryMode("");
              setRecoveryMessage("");
            }}>
              Back to sign in
            </button>
          </section>
        </div>
      );
    }

    return (
      <div className="authShell">
        <div className="authBrand"><span className="shield">S</span><span>SecureID</span></div>

        <section className="authCard">
          <div className="eyebrow">SECURE DIGITAL IDENTITY</div>

          <h1>{authMode === "register" ? "Create your account" : "Welcome back"}</h1>

          <p>
            Protect your digital identity with secure authentication,
            MFA and privacy-first sharing.
          </p>

          <div className="authTabs">
            <button
              className={authMode === "login" ? "active" : ""}
              onClick={() => {
                setAuthMode("login");
                setAuthMessage("");
                setRecoveryMessage("");
              }}
            >
              Sign in
            </button>

            <button
              className={authMode === "register" ? "active" : ""}
              onClick={() => {
                setAuthMode("register");
                setAuthMessage("");
                setRecoveryMessage("");
              }}
            >
              Create account
            </button>
          </div>

          <form onSubmit={submitAuth}>
            <label>Email address
              <input
                type="email"
                required
                maxLength={254}
                autoComplete="email"
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
              />
            </label>

            <label>Password
              <input
                type="password"
                required
                minLength={12}
                maxLength={72}
                autoComplete={authMode === "register" ? "new-password" : "current-password"}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
              />
            </label>

            <button className="primary full" disabled={authLoading}>
              {authLoading
                ? "Authenticating…"
                : authMode === "register"
                  ? "Create account"
                  : "Sign in"}
            </button>
          </form>

          <div className="authMessage">{authMessage}</div>
          <div className="authMessage">{verificationMessage}</div>

          {authMode === "login" && (
            <>
              <button
                className="textButton"
                onClick={() => {
                  setRecoveryMode("forgot");
                  setRecoveryMessage("");
                  setAuthMessage("");
                }}
              >
                Forgot password?
              </button>

              {authMessage && /verif/i.test(authMessage) && (
                <button
                  className="textButton"
                  disabled={recoveryLoading}
                  onClick={resendVerification}
                >
                  {recoveryLoading ? "Sending…" : "Resend verification email"}
                </button>
              )}
            </>
          )}

          <small>Multi-factor verification is required after sign-in.</small><div className="authLegalLinks"><button className="textButton" type="button" onClick={() => setPage("legal")}>Privacy & Terms</button></div>
        </section>
        {showWelcome && <WelcomeSplash onClose={() => setShowWelcome(false)} />}
      </div>
    );
  }

  if (institutionAdminCheck) return <div className="institutionAdminLoading"><div className="spinner" /><p>Loading your institution workspace…</p></div>;
  if (institutionAccessCheckError && isAuthenticated && mfaVerified && sessionRole !== "owner") return <div className="institutionAccessCheckFailed"><span className="institutionAdminSecureMark">S</span><h1>Institution access unavailable</h1><p>{institutionAccessCheckError} Try again before opening another SecureID area.</p><div><button type="button" className="institutionAdminSignOut" onClick={() => window.location.reload()}>Try again</button><button type="button" className="institutionAdminSignOut" onClick={signOut}>Sign out</button></div></div>;
  if (institutionAdminContext && sessionRole !== "owner" && mfaVerified) {
    const institutionType = institutionAdminContext.institutionType || "college";
    const institutionLabel = institutionType === "school" ? "School" : institutionType === "university" ? "University" : "College";
    return <div className={`institutionAdminApp institutionAdminApp-${institutionType}`}>
      <header className="institutionAdminTopbar">
        <div className="institutionAdminTopbarBrand"><span className="institutionAdminSecureMark">S</span><div><strong>SecureID</strong><small>{institutionLabel} workspace</small></div></div>
        <div className="institutionAdminTopbarContext"><span className="institutionAdminOnline" />{institutionAdminContext.institutionName}<small>{sessionUser}</small></div>
        <button type="button" className="institutionAdminSignOut" onClick={signOut}>Sign out</button>
      </header>
      <Suspense fallback={<div className="institutionAdminLoading"><div className="spinner" /><p>Opening your dashboard…</p></div>}>
        <InstitutionModules key={institutionAdminContext.institutionId} institutionId={institutionAdminContext.institutionId} institutionName={institutionAdminContext.institutionName} institutionType={institutionType} />
      </Suspense>
    </div>;
  }

  return <div className="shell">
    <aside className="sidebar"><div className="brand"><span className="shield">S</span><div><strong>SecureID</strong><small>Identity wallet</small></div></div><div className="navLabel">YOUR WALLET</div><nav>{navItems.filter(([id]) => (!["admin", "admin-documents"].includes(id) || sessionRole === "owner") && (sessionRole !== "owner" || !["college", "parent"].includes(id))).map(([id, label, icon]) => <button key={id} type="button" className={page === id ? "navItem active" : "navItem"} onClick={() => { setPage(id); const targetPath = id === "admin" ? "/admin" : "/"; if (window.location.pathname !== targetPath) window.history.pushState({ page: id }, "", targetPath); }}><span className="navIcon"><SecureIcon name={icon} size={18} /></span>{label}</button>)}</nav><div className="sideBottom"><div className="privacy"><span>✓</span><div><strong>Privacy first</strong><p>Only share the claims you choose.</p></div></div></div></aside>
    <main className="main" data-smartfill-page={page}>{page !== "scholarships" && <SmartFill page={page} />}<header className="topbar"><div><div className="breadcrumb">SECUREID / {navItems.find(([id]) => id === page)?.[1].toUpperCase()}</div><h1>{page === "identity" ? "My SecureID" : navItems.find(([id]) => id === page)?.[1]}</h1></div><div className="topbarActions"><InstallSecureIDButton /><div className="textSizeControls" role="group" aria-label="Text size controls"><button type="button" className="textSizeButton" aria-label="Decrease text size" disabled={textScale <= 85} onClick={() => setTextScale((size) => Math.max(85, size - 5))}>A−</button><span aria-live="polite">{textScale}%</span><button type="button" className="textSizeButton" aria-label="Increase text size" disabled={textScale >= 125} onClick={() => setTextScale((size) => Math.min(125, size + 5))}>A+</button></div><div className="account"><span className="online" />{sessionUser}<span className="verifiedBadge">{mfaVerified ? "MFA verified" : "MFA pending"}</span><span className={sessionRole === "owner" ? "verifiedBadge ownerRoleBadge" : "verifiedBadge"}>{sessionRole === "owner" ? "Owner" : "User"}</span></div><button type="button" className="signOut topbarSignOut" onClick={signOut}>Sign out</button></div></header>

      {page === "dashboard" && <SecurityDashboard sessionRole={sessionRole} />}
      {page === "admin" && sessionRole === "owner" && <OwnerAdminDashboard />}
      {page === "admin" && sessionRole !== "owner" && <section className="content"><div className="panel">Owner permissions are required.</div></section>}
      {page === "admin-documents" && sessionRole === "owner" && <section className="content documentWorkspace"><AdminDocumentVault /></section>}
      {page === "admin-documents" && sessionRole !== "owner" && <section className="content"><div className="panel">Owner permissions are required.</div></section>}

      {page === "documents" && <section className="content documentWorkspace"><DocumentVault /></section>}
      {page === "scholarships" && <ScholarshipFinder />}

      {page === "identity" && <section className="content"><div className="functionHero"><div><div className="eyebrow dark">SECUREID SECURITY CENTER</div><h2>Privacy-first identity, protected by design.</h2><p>Keep control of your identity while every important action stays protected.</p></div><FunctionVisual label="SecureID identity protection" /></div><div className="profileGrid"><section className="panel profilePanel"><div className="panelHead"><div><div className="eyebrow dark">IDENTITY PROFILE</div><h2>Your identity profile</h2></div><span className="statusBadge success">✓ Account active</span></div><div className="profile"><div className="avatar">{sessionUser.slice(0, 1).toUpperCase()}</div><div><h3>{sessionUser.split("@")[0]}</h3><p>{sessionUser}</p></div></div><div className="details"><div><span>Identity ID</span><strong>SID-{sessionUser.slice(0, 4).toUpperCase()}-••••</strong></div><div><span>Authentication</span><strong>{mfaVerified ? "MFA verified" : "Verification required"}</strong></div><div><span>Wallet status</span><strong>{wallet.locked ? "Locked" : "Active"}</strong></div></div></section><section className="panel statusPanel"><div className="eyebrow dark">ACCOUNT SECURITY</div><h2>{riskState.label}</h2><div className={`securityIcon ${riskState.tone}`}>{riskState.tone === "success" ? "✓" : riskState.tone === "warning" ? "!" : "!"}</div><p>{riskState.detail}</p><div className="securityRow"><span>MFA</span><strong>{mfaVerified ? "Enabled" : "Required"}</strong></div><div className="securityRow"><span>Wallet</span><strong>{wallet.locked ? "Locked" : "Protected"}</strong></div></section></div><IdentityProfileEditor/><div className="note"><strong>Privacy note</strong><span>Your SecureID wallet keeps sharing selective. A share only includes the claims you explicitly select.</span></div></section>}

      {page === "share" && <section className="content narrow"><div className="functionHero compact"><div><div className="eyebrow dark">SELECTIVE DISCLOSURE</div><h2>Share only what you need.</h2><p>Secure, controlled identity sharing with time-limited access.</p></div><FunctionVisual label="SecureID secure sharing" /></div><section className="panel studentProofPanel"><div className="eyebrow dark">STUDENT PROOF SUBMISSION</div><h2>Submit student / institution proof</h2><p className="lead">Upload a student ID or institution document for a future independent review. SecureID currently records proof submission only; it does not certify your enrollment or identity.</p><form onSubmit={submitIdentityProof} className="studentProofForm"><label><span>Proof type</span><select value={proofCategory} onChange={(event) => setProofCategory(event.target.value)} disabled={proofBusy || wallet.locked}><option value="student_id">Student ID</option><option value="institution_proof">College / institution proof</option></select></label><label><span>PDF or image (max 10 MB)</span><input type="file" accept="application/pdf,image/jpeg,image/png,image/webp" onChange={(event) => setProofFile(event.target.files?.[0] || null)} disabled={proofBusy || wallet.locked} required /></label><button className="primary" type="submit" disabled={!proofFile || proofBusy || wallet.locked || !mfaVerified}>{proofBusy ? "Uploading securely…" : "Upload proof"}</button></form>{proofStatus && <div className="studentProofStatus"><strong>Submission status: {proofStatus.status}</strong><span>Student ID proof: {proofStatus.proofs?.studentId ? "Submitted" : "Not submitted"}</span><span>Institution proof: {proofStatus.proofs?.institution ? "Submitted" : "Not submitted"}</span></div>}{proofMessage && <p className="studentProofMessage" role="status">{proofMessage}</p>}<p className="studentSharePrivacyNote">Upload only documents you are authorized to store. Submitted proof is not the same as college approval or government verification.</p></section><section className="panel"><div className="eyebrow dark">SELECTIVE DISCLOSURE</div><h2>Share only what you need</h2><p className="lead">Choose the identity claims you want to include. Your wallet will not create a share while it is locked, and MFA must be verified.</p><div className="studentSharePreset"><div><strong>STUDENT / COLLEGE VERIFICATION</strong><p>Start with only Name, College, Student ID and Verification Status. You can change every selection before sharing.</p></div><button type="button" className="secondary" onClick={applyCollegeVerificationPreset} disabled={wallet.locked}>Use college preset</button></div><div className="institutionCredentialShare"><div className="eyebrow dark">INSTITUTION-ISSUED CREDENTIAL</div><label className="shareContextField"><span>Include an issued certificate (optional)</span><select value={selectedCredentialId} onChange={event=>setSelectedCredentialId(event.target.value)} disabled={wallet.locked}><option value="">Do not include a credential</option>{issuedCredentials.map(item=><option key={item.certificateId} value={item.certificateId}>{item.institutionName} · {item.certificateType.replaceAll("_"," ")} · {item.serialNumber}</option>)}</select></label><p className="studentSharePrivacyNote">{issuedCredentials.length ? "Only active, non-revoked certificates issued to your SecureID account can be included. The share link expires in 15 minutes, can be revoked, and checks the institution record again when opened." : "No active institution-issued credentials are available on this account yet. Ask your institution to issue a certificate first."} This is not government identity verification.</p></div><p className="studentSharePrivacyNote">Privacy by default: do not include Aadhaar, PAN, address, date of birth, phone or email unless the recipient specifically needs them. A SecureID share proves that the link was created after MFA; it does not mean your college has verified the claims.</p><div className="claimGrid">{[["name","Name"],["age","Age"],["dateOfBirth","Date of Birth"],["address","Address"],["email","Email"],["phone","Phone Number"],["identityId","Identity ID"],["college","College / Institution"],["studentId","Student ID"],["governmentId","Government ID (masked)"],["verificationStatus","Verification Status"]].map(([key,label]) => <label className={`claim ${wallet.shareData[key] ? "selected" : ""}`} key={key}><input type="checkbox" checked={wallet.shareData[key]} onChange={() => toggleShareData(key)} disabled={wallet.locked} /><span>{label}</span></label>)}</div><label className="shareContextField"><span>Share purpose</span><input maxLength={160} value={shareContext} onChange={(e) => setShareContext(e.target.value)} placeholder="e.g. College verification" disabled={wallet.locked} /><small>Optional: tell the recipient why you are sharing this information.</small></label><button className="primary" onClick={generateSecureShare} disabled={wallet.locked || busyAction === "share" || !mfaVerified}>{busyAction === "share" ? "Generating…" : "Generate secure share"}</button>{shareToken && <div className="shareResult"><strong>Secure share created</strong><p>Keep this token private and only provide it to the intended recipient.</p><code>{window.location.origin + "/share/" + shareToken}</code><div className="shareLinkActions"><button className="primary" onClick={shareSecureLink} type="button">Share now</button><button className="textButton" onClick={copySecureLink} type="button">Copy link</button></div><p className="shareHint">Send this link through WhatsApp, email, SMS, or any app you normally use. The recipient does not need a SecureID account.</p><p className="shareExpiry">{shareRemaining || "Expires soon"} · {shareExpiresAt ? new Date(shareExpiresAt).toLocaleString() : ""}</p><button className="textButton" onClick={revokeSecureShares} disabled={busyAction === "revoke"}>{busyAction === "revoke" ? "Revoking…" : "Revoke active shares"}</button></div>}<SecureShareQR token={shareToken} expiresAt={shareExpiresAt} /></section></section>}

      {page === "safety" && <section className="content narrow"><div className="functionHero compact"><div><div className="eyebrow dark">SECURITY CHECK</div><h2>Check before you trust.</h2><p>Review a website address for common phishing and impersonation warning signs.</p></div><FunctionVisual label="SecureID safety protection" /></div><section className="panel"><div className="eyebrow dark">ADVANCED WEBSITE CHECK</div><h2>Check a website before you sign in</h2><p className="lead">SecureID reviews multiple URL warning signs and explains each result. It cannot certify a website as safe.</p><div className="urlForm"><input value={phishingUrl} onChange={(e) => setPhishingUrl(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") scanPhishingUrl(); }} placeholder="https://example.com" aria-label="Website address" autoComplete="url" /><button className="primary" onClick={scanPhishingUrl}>Analyze website</button></div>{phishingResult && <div className={`scanResult scanResultAdvanced ${phishingResult.level || "invalid"}`} aria-live="polite"><div className="scanSummaryTop"><strong>{phishingResult.level === "high" ? "HIGH RISK INDICATORS" : phishingResult.level === "medium" ? "CAUTION — REVIEW NEEDED" : phishingResult.level === "low" ? "NO MAJOR URL WARNINGS FOUND" : "ADDRESS NEEDS ATTENTION"}</strong>{phishingResult.level !== "invalid" && <span className="riskScore">Heuristic risk score: {phishingResult.score}/100</span>}</div><p>{phishingResult.summary || phishingResult.text}</p>{phishingResult.host && <p><strong>Analyzed domain:</strong> <code>{phishingResult.host}</code></p>}{phishingResult.liveCheck && <div className={`liveReputation liveReputation-${phishingResult.liveCheck.status}`} role="status"><strong>{phishingResult.liveCheck.status === "threat_found" ? "LIVE THREAT FOUND" : phishingResult.liveCheck.status === "no_match" ? "LIVE CHECK: NO KNOWN MATCH" : phishingResult.liveCheck.status === "checking" ? "LIVE REPUTATION CHECK" : phishingResult.liveCheck.status === "not_configured" ? "LIVE CHECK NOT CONFIGURED" : "LIVE CHECK UNAVAILABLE"}</strong><p>{phishingResult.liveCheck.message}</p>{phishingResult.liveCheck.threats?.length > 0 && <ul>{phishingResult.liveCheck.threats.map((threat, index) => <li key={`${threat.type}-${index}`}>{threat.type.replaceAll("_", " ")} · {threat.platform.replaceAll("_", " ")}</li>)}</ul>}{phishingResult.liveCheck.checkedAt && <small>Checked {new Date(phishingResult.liveCheck.checkedAt).toLocaleString()}</small>}</div>}{phishingResult.checks?.length > 0 && <div className="scanChecks"><h3>What we checked</h3>{phishingResult.checks.map((check, index) => <div className="scanCheckRow" key={`${check.label}-${index}`}><span className={`checkDot ${check.severity}`}>{check.severity === "good" ? "✓" : "!"}</span><div><strong>{check.label}</strong><p>{check.detail}</p></div></div>)}</div>}<div className="scanRecommendation"><strong>Recommended next step</strong><p>{phishingResult.recommendation}</p></div>{phishingResult.limitations && <p className="scanLimitations">{phishingResult.limitations}</p>}</div>}<div className="tips"><div><strong>HTTPS is not a trust badge</strong><span>Scam websites can also use HTTPS. Verify the exact registered domain.</span></div><div><strong>Never share OTPs</strong><span>Do not give verification codes or passwords to another person or an unexpected website.</span></div><div><strong>Use official sources</strong><span>For banks and government services, open the official website independently instead of following an unsolicited link.</span></div></div></section></section>}

      {page === "activity" && <SecurityActivity />}

      {page === "sessions" && <SecuritySessions />}

      {page === "shares" && <ShareManagement />}

      {page === "college" && sessionRole !== "owner" && <CollegeWorkspace />}
      {page === "college" && sessionRole === "owner" && <section className="content"><div className="panel">College operational workspace is restricted to the institution's authorized staff. Your Owner Dashboard contains sponsorship and subscription controls only.</div></section>}

      {page === "parent" && sessionRole !== "owner" && <ParentPortal />}
      {page === "parent" && sessionRole === "owner" && <section className="content"><div className="panel">Parent and student records are private to linked parent accounts and authorized school staff.</div></section>}

      {page === "account" && <AccountSecurity />}

      {page === "legal" && <section className="content narrow legalCombined"><div className="functionHero compact"><div><div className="eyebrow dark">PRIVACY CENTER · TERMS & RESPONSIBLE USE</div><h2>Your identity stays under your control.</h2><p>Review what SecureID handles and how to use its privacy controls.</p></div><FunctionVisual label="SecureID privacy protection" /></div><section className="panel"><h2>Privacy notice</h2><p className="lead">SecureID is an identity-wallet application. The information below describes the categories of data used by the current product features; it is not a substitute for a full legal review.</p><div className="tips"><div><strong>Account and security data</strong><span>Your account email, authentication and MFA state, session/device metadata, and security activity may be processed to operate and protect your account.</span></div><div><strong>Identity and documents</strong><span>Identity profile fields and documents you choose to add are used to provide wallet and document-vault features.</span></div><div><strong>Selective sharing</strong><span>When you create a share, the selected claims are made available to someone who has the share link until it expires or is revoked. Only share links with the intended recipient.</span></div><div><strong>Account controls</strong><span>Use the Account security area to review available account controls. Data retention periods, service-provider details, and a verified privacy contact should be confirmed by the service operator before public launch.</span></div></div><div className="note"><strong>Before using real documents</strong><span>Do not upload highly sensitive documents until the operator has published complete retention, contact, backup/restore, and incident-response details.</span></div></section><section className="panel"><h2>Service-use summary</h2><p className="lead">This is a plain-language usage summary, not a final legal agreement. The service operator should review and publish complete terms before launch.</p><div className="tips"><div><strong>Protect your account</strong><span>Use a unique password, complete MFA, keep recovery codes private, and sign out on devices you do not control.</span></div><div><strong>Share responsibly</strong><span>Check every selected identity claim and the purpose before generating a link. A recipient with the link may view the selected information while the share is valid.</span></div><div><strong>Upload only what you need</strong><span>Upload documents only when you have the right to store and share them. Do not upload someone else's identity documents without permission.</span></div><div><strong>No guarantee of external decisions</strong><span>SecureID's website checks and verification indicators do not guarantee that a website, recipient, document, or external decision is safe or officially accepted.</span></div><div><strong>Operator details still required</strong><span>Before launch, publish the operator's legal identity, contact details, full terms, dispute process, governing law, and applicable service limitations.</span></div></div></section></section>}

      {page === "lock" && <section className="content narrow"><div className="functionHero compact"><div><div className="eyebrow dark">EMERGENCY CONTROL</div><h2>Stay in control of access.</h2><p>Pause identity sharing whenever you need extra protection.</p></div><FunctionVisual label="SecureID emergency protection" /></div><section className={`panel lockPanel ${wallet.locked ? "locked" : ""}`}><div className="lockGraphic">{wallet.locked ? "!" : "✓"}</div><div className="eyebrow dark">EMERGENCY ACCESS CONTROL</div><h2>{wallet.locked ? "Your wallet is locked" : "Your wallet is active"}</h2><p className="lead">{wallet.locked ? "Sharing is paused. Restore access when you are ready and have confirmed your account is secure." : "If you suspect unauthorized activity, lock the wallet immediately to pause selective sharing."}</p><button className={wallet.locked ? "primary" : "dangerButton"} onClick={toggleLock} disabled={busyAction === "lock"}>{busyAction === "lock" ? "Updating…" : wallet.locked ? "Restore access" : "Emergency lock"}</button><div className="lockFacts"><span>Current status <strong>{wallet.locked ? "Locked" : "Active"}</strong></span><span>Identity sharing <strong>{wallet.locked ? "Paused" : "Available"}</strong></span></div></section></section>}

      <footer>SecureID · Privacy-first identity wallet <span><button type="button" className="footerLink" onClick={() => setPage("legal")}>Privacy & Terms</button> · Security · Privacy · Trust</span></footer>
    </main>
    {showWelcome && !publicShare && !publicDocumentShare && <WelcomeSplash onClose={() => setShowWelcome(false)} />}
    {mfaRequired && <div className="modalBackdrop"><section className="mfaModal"><div className="modalShield">S</div><div className="eyebrow dark">MULTI-FACTOR VERIFICATION</div><h2>Verify your identity</h2><p>{mfaRecoveryMode ? "Enter one of your one-time recovery codes." : mfaLoading ? <>Sending a six-digit code to <strong>{sessionUser}</strong>…</> : challengeId ? <>The email provider accepted a code request for <strong>{sessionUser}</strong>. Check Inbox, Spam, and Promotions.</> : <>No active email code exists yet. Send a code to <strong>{sessionUser}</strong> before entering one.</>}</p><form onSubmit={verifyOtp}><input className="otpInput" inputMode={mfaRecoveryMode ? "text" : "numeric"} autoComplete={mfaRecoveryMode ? "off" : "one-time-code"} pattern={mfaRecoveryMode ? "[A-Za-z0-9-]{16,24}" : "[0-9]{6}"} maxLength={mfaRecoveryMode ? 24 : 6} value={otp} onChange={(e) => setOtp(mfaRecoveryMode ? e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, "") : e.target.value.replace(/\D/g, ""))} placeholder={mfaRecoveryMode ? "AB12-CD34-EF56-7890" : "000000"} required /><button className="primary full" disabled={mfaLoading || (!mfaRecoveryMode && (otp.length !== 6 || !challengeId)) || (mfaRecoveryMode && otp.length < 16)}>{mfaLoading ? "Verifying…" : mfaRecoveryMode ? "Use recovery code" : "Verify MFA"}</button></form>{!mfaRecoveryMode && <label className="trustDeviceRow"><input type="checkbox" checked={trustDevice} onChange={e=>setTrustDevice(e.target.checked)} /> <span><strong>Trust this device for 30 days</strong><small>Only use this on a personal device you control.</small></span></label>}{!mfaRecoveryMode && <button className="textButton" disabled={mfaLoading || resendCooldown > 0} onClick={requestOtp}>{resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : challengeId ? "Resend code" : "Send code"}</button>}<button className="textButton" disabled={mfaLoading} onClick={() => { setMfaRecoveryMode((value) => !value); setOtp(""); setMfaMessage(""); }}>{mfaRecoveryMode ? "Use email verification code" : "Use a recovery code instead"}</button><div className="mfaMessage" role="status" aria-live="polite">{mfaMessage}</div></section></div>}
  </div>;
}

class SecureIDErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false };
  }
  static getDerivedStateFromError() {
    return { hasError: true };
  }
  componentDidCatch(error) {
    console.error("SecureID interface error:", error);
  }
  render() {
    if (this.state.hasError) {
      return <main className="appErrorFallback" role="alert">
        <div className="appErrorIcon">🛡️</div>
        <h1>SecureID is temporarily unavailable</h1>
        <p>Your account data has not been intentionally changed. Reload the page to try again.</p>
        <button className="primary" onClick={() => window.location.reload()}>Reload SecureID</button>
      </main>;
    }
    return this.props.children;
  }
}

export default function SecureIDApp() {
  return <SecureIDErrorBoundary><Suspense fallback={<div className="loadingPage"><div className="spinner" /><span>Loading SecureID…</span></div>}><App /></Suspense></SecureIDErrorBoundary>;
}









