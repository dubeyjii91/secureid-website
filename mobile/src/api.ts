import * as SecureStore from "expo-secure-store";
import * as FileSystem from "expo-file-system/legacy";
import * as Sharing from "expo-sharing";

export const API_BASE_URL = "https://secureid-production-b732.up.railway.app";
const TOKEN_KEY = "secureid.native.session.v1";
const CLIENT_HEADER = "X-SecureID-Client";

type ApiError = Error & { status?: number; payload?: any };
export type SessionUser = { email: string; role?: string; mfaVerified: boolean; trustedDevice?: boolean };
export type InstitutionMembership = { institutionId: string; institutionName: string; institutionType?: "school" | "college" | "university"; role: string; baseRole?: string; status: string };
export type StaffAttendanceSession = { id: string; title: string; status: "open" | "closed"; createdAt: string; expiresAt: string; closedAt?: string | null; checkInCount?: number };
export type StaffAttendanceRecord = { id: string; sessionId: string; sessionTitle: string; checkedInAt: string; userId?: string; email?: string };
export type DocumentRecord = { id: string; name: string; mimeType: string; sizeBytes: number; category?: string; expiryDate?: string | null; createdAt: number | string };
export type ShareRecord = { id: string; type: "identity" | "document"; name?: string; contextLabel?: string; claims?: string[]; createdAt: string; expiresAt: string; revokedAt?: string | null; accessCount?: number };

let csrfToken = "";

async function readPayload(response: Response) {
  const text = await response.text();
  let payload: any = {};
  try { payload = text ? JSON.parse(text) : {}; } catch { payload = { message: text || "Unexpected server response." }; }
  if (!response.ok || payload.success === false) {
    const error = new Error(payload.message || `SecureID request failed (${response.status}).`) as ApiError;
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}

async function bootstrapCsrf() {
  const response = await fetch(`${API_BASE_URL}/api/auth/csrf`, {
    method: "GET",
    headers: { [CLIENT_HEADER]: "native", Accept: "application/json" },
  });
  const payload = await readPayload(response);
  if (typeof payload.csrfToken !== "string" || payload.csrfToken.length < 32) {
    throw new Error("Secure sign-in could not initialize. Please update SecureID and try again.");
  }
  csrfToken = payload.csrfToken;
}

async function request<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  const headers = new Headers(options.headers || {});
  headers.set(CLIENT_HEADER, "native");
  headers.set("Accept", "application/json");
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (options.body && !(options.body instanceof FormData)) headers.set("Content-Type", "application/json");
  const response = await fetch(`${API_BASE_URL}${path}`, { ...options, headers });
  try {
    return await readPayload(response) as T;
  } catch (error) {
    if ((error as ApiError)?.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
    throw error;
  }
}

export async function signIn(email: string, password: string) {
  await bootstrapCsrf();
  const cookieName = "__Host-secureid.csrf";
  const response = await fetch(`${API_BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: {
      [CLIENT_HEADER]: "native",
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Cookie: `${cookieName}=${encodeURIComponent(csrfToken)}`,
      Accept: "application/json",
    },
    body: JSON.stringify({ email: email.trim().toLowerCase(), password }),
  });
  const payload = await readPayload(response);
  if (typeof payload.nativeSessionToken !== "string" || payload.nativeSessionToken.length < 40) {
    throw new Error("The server did not issue a native session. The SecureID API update must be deployed first.");
  }
  await SecureStore.setItemAsync(TOKEN_KEY, payload.nativeSessionToken, {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  return payload;
}

async function unauthenticatedPost<T = any>(path: string, payload: Record<string, unknown>) {
  await bootstrapCsrf();
  const cookieName = "__Host-secureid.csrf";
  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      [CLIENT_HEADER]: "native",
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken,
      Cookie: `${cookieName}=${encodeURIComponent(csrfToken)}`,
      Accept: "application/json",
    },
    body: JSON.stringify(payload),
  });
  return readPayload(response) as Promise<T>;
}

export async function registerAccount(email: string, password: string) {
  return unauthenticatedPost<{ success: boolean; message: string }>("/api/auth/register", {
    email: email.trim().toLowerCase(),
    password,
  });
}

export async function requestPasswordReset(email: string) {
  return unauthenticatedPost<{ success: boolean; message: string }>("/api/auth/forgot-password", {
    email: email.trim().toLowerCase(),
  });
}

export async function requestMfaCode() {
  return request<{ success: boolean; challengeId: string; expiresIn: number; resendAvailableIn: number; message: string }>("/api/mfa/challenge", {
    method: "POST", body: JSON.stringify({}),
  });
}

export async function verifyMfa(code: string, challengeId: string, trustDevice = true) {
  return request<{ success: boolean; user: SessionUser; message: string }>("/api/mfa/verify", {
    method: "POST", body: JSON.stringify({ code: code.trim(), challengeId, trustDevice }),
  });
}

export async function getSession() {
  return request<{ success: boolean; user: SessionUser; wallet: any }>("/api/auth/session");
}

export type InstitutionReviewSubmission = {
  id: string; institutionId: string; institutionName: string; documentId: string; documentName: string;
  documentCategory: string; purpose: string; status: "submitted" | "needs_correction" | "approved" | "rejected" | "withdrawn";
  consentedAt: string; consentVersion: string; fileAccessConsentedAt: string | null;
  fileAccessConsentVersion: string | null; fileAccessExpiresAt: string | null; reviewNote?: string; createdAt: string;
};
export async function listMyInstitutionReviewSubmissions() {
  const result = await request<{ success: boolean; submissions: InstitutionReviewSubmission[] }>("/api/institutions/my-review-submissions");
  if (!result.success || !Array.isArray(result.submissions)) throw new Error("Institution document submissions could not be loaded.");
  return result.submissions;
}
export async function createInstitutionReviewSubmission(payload: { institutionId: string; documentId: string; purpose: string; consent: boolean; fileAccessConsent: boolean }) {
  return request<{ success: boolean; submission: InstitutionReviewSubmission }>("/api/institutions/review-submissions", {
    method: "POST", body: JSON.stringify({
      ...payload,
      ...(payload.fileAccessConsent ? { fileAccessConsentVersion: "college-review-file-v1" } : {}),
    }),
  });
}
export type InstitutionReviewSubmissionAudit = {
  audit: Array<{ action: string; fromStatus?: string | null; toStatus?: string | null; createdAt: string; actorEmail: string }>;
  documentAccess: Array<{ outcome: "success" | "denied" | "expired" | "not_found" | "error"; createdAt: string; actorEmail: string }>;
};
export async function getInstitutionReviewSubmissionAudit(submissionId: string) {
  const id = encodeURIComponent(submissionId);
  const result = await request<{ success: boolean } & InstitutionReviewSubmissionAudit>(`/api/institutions/review-submissions/${id}/audit`);
  if (!result.success) throw new Error("Document access history could not be loaded.");
  return result;
}
export async function grantInstitutionReviewFileAccess(submissionId: string) {
  const id = encodeURIComponent(submissionId);
  return request<{ success: boolean; fileAccessConsentedAt: string; fileAccessConsentVersion: string; fileAccessExpiresAt: string }>(
    `/api/institutions/review-submissions/${id}/file-access-consent`,
    { method: "POST", body: JSON.stringify({ consent: true, consentVersion: "college-review-file-v1" }) },
  );
}
export async function revokeInstitutionReviewFileAccess(submissionId: string) {
  const id = encodeURIComponent(submissionId);
  return request<{ success: boolean; revoked: boolean }>(`/api/institutions/review-submissions/${id}/file-access-consent`, { method: "DELETE" });
}
export async function listInstitutionMemberships() {
  return request<{ success: boolean; memberships: InstitutionMembership[] }>("/api/institutions/memberships");
}

export type ParentPortalChild = { institutionId: string; institutionName: string; studentUserId: string; studentNumber: string; studentEmail: string; relationship: string; linkedAt: string };
export type ParentPortalChildData = {
  child: { institutionName: string; studentNumber?: string; studentEmail?: string; program?: string; academicYear?: string; relationship?: string };
  attendance: Array<{ date: string; status: string; subject: string }>;
  invoices: Array<{ id: string; feeHead: string; amountPaise: number; paidPaise?: number; refundedPaise?: number; waivedPaise?: number; pendingWaiverPaise?: number; outstandingPaise?: number; dueDate?: string; status: string; installments?: Array<{installmentNumber:number;amountPaise:number;paidPaise:number;waivedPaise:number;dueDate:string;status:string;paidAt?:string|null}> }>;
  results: Array<{ title: string; subject: string; examDate: string; marksHundredths: number; totalMarksHundredths: number }>;
  homework: Array<{ id: string; title: string; subject?: string; body: string; dueAt?: string }>;
  notices: Array<{ id: string; title: string; subject?: string; classLabel?: string; body: string; createdAt: string }>;
  transport?: Array<{id:string;academicYear:string;effectiveFrom:string;routeName:string;routeCode:string;registrationNumber:string;vehicleType:string;driverName:string;driverPhone?:string|null;attendantName?:string|null;attendantPhone?:string|null;stopName:string;pickupTime?:string|null;dropTime?:string|null;feePaise:number}>;
};
export async function getParentPortalChildren() {
  return request<{ success: boolean; children: ParentPortalChild[] }>("/api/parent-portal/children");
}
export async function getParentPortalChild(institutionId: string, studentUserId: string) {
  const institution = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  return request<{ success: boolean } & ParentPortalChildData>(`/api/parent-portal/children/${student}?institutionId=${institution}`);
}

export type StaffLeaveRequest = { id: string; staffId: string; staffName: string; employeeCode?: string; leaveType: string; startsOn: string; endsOn: string; reason: string; status: "pending" | "approved" | "rejected" | "cancelled"; reviewNote?: string | null; createdAt: string };
export async function getInstitutionStaffLeave(institutionId: string) {
  return request<{ success: boolean; requests: StaffLeaveRequest[] }>(`/api/institutions/${encodeURIComponent(institutionId)}/hr/leave`);
}
export async function requestInstitutionStaffLeave(institutionId: string, payload: { leaveType: string; startsOn: string; endsOn: string; reason: string }) {
  return request<{ success: boolean; request: { id: string; status: string } }>(`/api/institutions/${encodeURIComponent(institutionId)}/hr/leave`, { method: "POST", body: JSON.stringify(payload) });
}

export type InstitutionCertificateRequest = {
  id: string; studentUserId: string; studentEmail: string; certificateType: "bonafide" | "character" | "transfer" | "fee_clearance";
  studentName: string; studentNumber: string; purpose: string; status: "pending" | "approved" | "rejected" | "issued";
  requestedAt: string; reviewNote?: string | null; certificateId?: string | null; serialNumber?: string | null; issuedAt?: string | null; revokedAt?: string | null;
};
export async function getInstitutionCertificates(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; requests: InstitutionCertificateRequest[] }>(`/api/institutions/${id}/certificates`);
}
export async function requestInstitutionCertificate(institutionId: string, payload: {
  certificateType: InstitutionCertificateRequest["certificateType"]; studentName: string; studentNumber: string; purpose: string;
}) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; request: { id: string; certificateType: string; status: string; requestedAt: string } }>(`/api/institutions/${id}/certificates`, {
    method: "POST", body: JSON.stringify(payload),
  });
}
export async function reviewInstitutionCertificate(institutionId: string, requestId: string, status: "approved" | "rejected", reviewNote: string) {
  const id = encodeURIComponent(institutionId), requestPath = encodeURIComponent(requestId);
  return request<{ success: boolean; status: string }>(`/api/institutions/${id}/certificates/${requestPath}`, {
    method: "PATCH", body: JSON.stringify({ status, reviewNote }),
  });
}
export async function issueInstitutionCertificate(institutionId: string, requestId: string) {
  const id = encodeURIComponent(institutionId), requestPath = encodeURIComponent(requestId);
  return request<{ success: boolean; certificate: { id: string; serialNumber: string; verificationToken: string; verificationPath: string; issuedAt: string; institutionName?: string } }>(
    `/api/institutions/${id}/certificates/${requestPath}/issue`, { method: "POST", body: JSON.stringify({}) },
  );
}

export async function startAttendanceSession(institutionId: string, title: string) {
  return request<{ success: boolean; session: StaffAttendanceSession }>(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions`, {
    method: "POST", body: JSON.stringify({ title }),
  });
}

export async function getAttendanceSessions(institutionId: string) {
  return request<{ success: boolean; sessions: StaffAttendanceSession[] }>(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions`);
}

export async function rotateAttendanceQr(institutionId: string, sessionId: string) {
  return request<{ success: boolean; challenge: { qrValue: string; qrCodeDataUrl: string; expiresAt: string; sessionTitle: string } }>(
    `/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(sessionId)}/qr`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function checkInWithAttendanceQr(qrValue: string) {
  return request<{ success: boolean; attendance: StaffAttendanceRecord }>("/api/institutions/attendance/check-in", {
    method: "POST", body: JSON.stringify({ qrValue }),
  });
}

export async function listMyStaffAttendance(institutionId: string) {
  return request<{ success: boolean; attendance: StaffAttendanceRecord[] }>(`/api/institutions/${encodeURIComponent(institutionId)}/attendance/my`);
}

export async function getAttendanceRecords(institutionId: string, sessionId: string) {
  return request<{ success: boolean; records: StaffAttendanceRecord[] }>(
    `/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(sessionId)}/records`,
  );
}

export async function closeAttendanceSession(institutionId: string, sessionId: string) {
  return request<{ success: boolean; status: "closed" }>(
    `/api/institutions/${encodeURIComponent(institutionId)}/attendance/sessions/${encodeURIComponent(sessionId)}/close`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function signOut() {
  try { await request("/api/auth/logout", { method: "POST", body: JSON.stringify({}) }); }
  finally { await SecureStore.deleteItemAsync(TOKEN_KEY); }
}

export async function deleteAccount(password: string) {
  const result = await request<{ success: boolean; message: string }>("/api/account", {
    method: "DELETE",
    body: JSON.stringify({ password }),
  });
  await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
  return result;
}

export type IdentityProfile = {
  name?: string;
  age?: string;
  dateOfBirth?: string;
  address?: string;
  email?: string;
  phone?: string;
  identityId?: string;
  college?: string;
  studentId?: string;
  governmentId?: string;
  fatherName?: string;
  motherName?: string;
  guardianName?: string;
  guardianRelationship?: string;
  spouseName?: string;
  emergencyContactName?: string;
  emergencyContactRelationship?: string;
  emergencyContactPhone?: string;
  nationality?: string;
  placeOfBirth?: string;
  verificationStatus?: string;
};

export async function getIdentityProfile() {
  return request<{ success: boolean; profile: IdentityProfile; updatedAt: number | null }>("/api/identity/profile");
}

export async function saveIdentityProfile(profile: IdentityProfile) {
  return request<{ success: boolean; profile: IdentityProfile; updatedAt: number }>("/api/identity/profile", {
    method: "PUT",
    body: JSON.stringify(profile),
  });
}

export async function listDocuments() {
  return request<{ success: boolean; documents: DocumentRecord[] }>("/api/documents");
}

export async function updateDocumentExpiry(id: string, expiryDate: string | null) {
  return request<{ success: boolean; expiryDate: string | null }>(`/api/documents/${encodeURIComponent(id)}/metadata`, {
    method: "PUT",
    body: JSON.stringify({ expiryDate }),
  });
}

export async function uploadDocument(file: { uri: string; name: string; mimeType?: string | null }) {
  const body = new FormData();
  body.append("documents", {
    uri: file.uri,
    name: file.name,
    type: file.mimeType || "application/octet-stream",
  } as any);
  return request<{ success: boolean; documents?: DocumentRecord[]; message?: string }>("/api/documents", {
    method: "POST", body,
  });
}

export type InstitutionIssuedCredential = {
  certificateId: string; institutionId: string; institutionName: string;
  certificateType: "bonafide" | "character" | "transfer" | "fee_clearance";
  serialNumber: string; studentName: string; studentNumber: string; purpose: string; issuedAt: string;
};
export async function getIssuedCredentials() {
  const result = await request<{ success: boolean; credentials: InstitutionIssuedCredential[] }>("/api/identity/issued-credentials");
  if (!result.success || !Array.isArray(result.credentials)) throw new Error("Issued institution credentials could not be loaded.");
  return result.credentials;
}
export async function createInstitutionCredentialShare(certificateId: string, shareReason = "Institution credential verification") {
  return request<{ success: boolean; shareToken: string; shareExpiresAt: string }>("/api/wallet/share", {
    method: "POST", body: JSON.stringify({ institutionCredentialId: certificateId, share_reason: shareReason }),
  });
}

export async function createDocumentShare(documentId: string, reasonText = "") {
  return request<{ success: boolean; shareToken: string; shareExpiresAt: string; document: { id: string; name: string } }>("/api/document-share", {
    method: "POST", body: JSON.stringify({ documentId, share_reason: reasonText }),
  });
}

export async function listShares() {
  return request<{ success: boolean; shares: ShareRecord[] }>("/api/security/shares");
}

export async function revokeShare(type: "identity" | "document", id: string) {
  return request<{ success: boolean }>("/api/security/shares/revoke", {
    method: "POST", body: JSON.stringify({ type, id }),
  });
}

export async function getSecurityDashboard() {
  return request<any>("/api/security/dashboard");
}

export async function deleteDocument(id: string) {
  return request<{ success: boolean }>(`/api/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

export async function listSessions() {
  return request<{ success: boolean; sessions: Array<{ id: string; current: boolean; createdAt: number; lastSeenAt: number; expiresAt: number; trustedUntil?: number | null; userAgent: string }> }>("/api/security/sessions");
}

export async function revokeSession(sessionId: string) {
  return request<{ success: boolean }>("/api/security/sessions/revoke", {
    method: "POST", body: JSON.stringify({ sessionId }),
  });
}

// Clean up a previous OCR temp file if Android terminated the app before its finally block ran.
export async function cleanupLocalOcrCache() {
  if (!FileSystem.cacheDirectory) return;
  try {
    const entries = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
    await Promise.all(entries
      .filter((entry) => entry.startsWith("secureid-local-ocr-"))
      .map((entry) => FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${entry}`, { idempotent: true }).catch(() => {})));
  } catch {}
}

// Downloads a user's already-stored image into a temporary private cache file for on-device OCR.
// The caller must delete the returned plaintext cache file in a finally block.
export async function downloadDocumentForLocalOcr(id: string) {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  if (!token) throw new Error("Sign in to scan this document.");
  if (!FileSystem.cacheDirectory) throw new Error("Device storage is unavailable.");
  const destination = `${FileSystem.cacheDirectory}secureid-local-ocr-${Date.now()}`;
  let result: FileSystem.FileSystemDownloadResult;
  try {
    result = await FileSystem.downloadAsync(
      `${API_BASE_URL}/api/documents/${encodeURIComponent(id)}`,
      destination,
      { headers: { [CLIENT_HEADER]: "native", Authorization: `Bearer ${token}` } },
    );
  } catch (error) {
    // A failed or interrupted transfer can leave a partial plaintext cache file.
    await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
    throw error;
  }
  if (result.status !== 200) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    if (result.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
    throw new Error(result.status === 403 ? "MFA verification is required to scan documents." : "SecureID could not prepare this document for local OCR.");
  }
  return result.uri;
}

// Remove stale plaintext download files left behind if Android terminated the app mid-share.
export async function cleanupLocalDownloadCache() {
  if (!FileSystem.cacheDirectory) return;
  try {
    const entries = await FileSystem.readDirectoryAsync(FileSystem.cacheDirectory);
    await Promise.all(entries
      .filter((entry) => entry.startsWith("secureid-download-"))
      .map((entry) => FileSystem.deleteAsync(`${FileSystem.cacheDirectory}${entry}`, { idempotent: true }).catch(() => {})));
  } catch {}
}

export async function downloadDocument(id: string, name: string, mimeType: string) {
  const token = await SecureStore.getItemAsync(TOKEN_KEY);
  if (!token) throw new Error("Sign in to download this document.");
  if (!FileSystem.cacheDirectory) throw new Error("Device storage is unavailable.");
  const safeName = name.replace(/[^A-Za-z0-9._-]/g, "_").slice(0, 100) || "secureid-document";
  const destination = `${FileSystem.cacheDirectory}secureid-download-${Date.now()}-${safeName}`;
  let result: FileSystem.FileSystemDownloadResult;
  try {
    result = await FileSystem.downloadAsync(
      `${API_BASE_URL}/api/documents/${encodeURIComponent(id)}`,
      destination,
      { headers: { [CLIENT_HEADER]: "native", Authorization: `Bearer ${token}` } },
    );
  } catch (error) {
    // An interrupted transfer can leave a partial plaintext cache file behind.
    await FileSystem.deleteAsync(destination, { idempotent: true }).catch(() => {});
    throw error;
  }
  if (result.status !== 200) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    if (result.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
    throw new Error(result.status === 403 ? "MFA verification is required to download documents." : "SecureID could not download this document.");
  }
  if (!(await Sharing.isAvailableAsync())) {
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
    throw new Error("No compatible app is available to open or share this document.");
  }
  try {
    await Sharing.shareAsync(result.uri, { mimeType, dialogTitle: `Open ${name}` });
  } finally {
    // Remove the temporary plaintext copy after the Android share sheet closes.
    await FileSystem.deleteAsync(result.uri, { idempotent: true }).catch(() => {});
  }
}


export type InstitutionWorkspaceOverview = {
  students: number;
  staff: number;
  courses: number;
  invoices: number;
  billedPaise: number;
  collectedPaise: number;
};

export async function getInstitutionWorkspaceOverview(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; overview: InstitutionWorkspaceOverview }>(
    `/api/institutions/${id}/operations/overview`,
  );
  if (!result.success || !result.overview) throw new Error("The institution overview is unavailable.");
  return result.overview;
}


export type InstitutionStudent = { userId: string; email: string; studentNumber?: string | null; department?: string | null; program?: string | null; academicYear?: string | null; status: string; membershipStatus: string };
export type InstitutionStaff = { id: string; fullName: string; email?: string | null; employeeCode?: string | null; department?: string | null; designation?: string | null; status: string };
export type InstitutionCourse = { id: string; courseCode: string; title: string; department?: string | null; academicYear: string };
export type InstitutionSection = { id: string; courseId: string; courseCode: string; courseTitle: string; sectionCode: string; sectionName: string; capacity?: number | null; enrolledCount: number; status: string };
export type InstitutionTimetableEntry = { id: string; courseId: string; courseCode: string; courseTitle: string; weekday: number; startsAt: string; endsAt: string; room?: string | null; staffName?: string | null };
export type InstitutionInvoice = { id: string; studentUserId: string; studentEmail: string; feeHead: string; description?: string | null; amountPaise: number; paidPaise: number; dueDate?: string | null; status: string };

async function institutionGet<T>(institutionId: string, path: string, key: string): Promise<T[]> {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; [name: string]: any }>(`/api/institutions/${id}/${path}`);
  const rows = result[key];
  if (!result.success || !Array.isArray(rows)) throw new Error("This school module could not be loaded.");
  return rows as T[];
}

export const getInstitutionStudents = (id: string) => institutionGet<InstitutionStudent>(id, "students", "students");
export const getInstitutionStaff = (id: string) => institutionGet<InstitutionStaff>(id, "staff", "staff");

export type InstitutionStaffAccess = { membershipId: string; institutionId: string; institutionName?: string; userId: string; email: string; role: "staff"; displayRole?: string; status: "active" | "suspended"; joinedAt: string };
export async function getInstitutionStaffAccess(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; staff: InstitutionStaffAccess[] }>(`/api/institutions/${id}/staff-memberships`);
  if (!result.success || !Array.isArray(result.staff)) throw new Error("Teacher / staff app access could not be loaded.");
  return result.staff;
}
export async function activateInstitutionStaffAccess(institutionId: string, email: string) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; staff: InstitutionStaffAccess }>(`/api/institutions/${id}/staff-memberships`, {
    method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
}
export type InstitutionStaffInvitation = { id: string; email: string; institutionName: string; expiresAt: string; acceptancePath: string };
export async function createInstitutionStaffInvitation(institutionId: string, email: string) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; invitation: InstitutionStaffInvitation }>(`/api/institutions/${id}/staff-invitations`, {
    method: "POST", body: JSON.stringify({ email: email.trim().toLowerCase() }),
  });
}
export async function acceptInstitutionStaffInvitation(token: string) {
  return request<{ success: boolean; membership: { membershipId: string; institutionId: string; institutionName: string; role: "staff"; status: "active" } }>(
    "/api/institutions/staff-invitations/accept", { method: "POST", body: JSON.stringify({ token }) },
  );
}
export async function updateInstitutionStaffAccess(institutionId: string, membershipId: string, status: "active" | "suspended") {
  const id = encodeURIComponent(institutionId), membership = encodeURIComponent(membershipId);
  return request<{ success: boolean; membership: { membershipId: string; status: "active" | "suspended" } }>(
    `/api/institutions/${id}/staff-memberships/${membership}`,
    { method: "PATCH", body: JSON.stringify({ status }) },
  );
}
export const getInstitutionCourses = (id: string) => institutionGet<InstitutionCourse>(id, "courses", "courses");
export async function createInstitutionCourse(institutionId: string, course: { courseCode: string; title: string; department?: string; academicYear: string }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; course: InstitutionCourse }>(`/api/institutions/${id}/courses`, {
    method: "POST", body: JSON.stringify(course),
  });
}
export const getInstitutionSections = (id: string) => institutionGet<InstitutionSection>(id, "sections", "sections");
export async function createInstitutionSection(institutionId: string, section: { courseId: string; sectionCode: string; sectionName: string; capacity?: number }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; section: InstitutionSection }>(`/api/institutions/${id}/sections`, {
    method: "POST", body: JSON.stringify(section),
  });
}
export async function updateInstitutionSection(institutionId: string, sectionId: string, update: { status: "active" | "inactive"; capacity?: number | null }) {
  const id = encodeURIComponent(institutionId), section = encodeURIComponent(sectionId);
  return request<{ success: boolean; status: string; capacity: number | null; enrolledCount: number }>(`/api/institutions/${id}/sections/${section}`, {
    method: "PATCH", body: JSON.stringify(update),
  });
}
export const getInstitutionTimetable = (id: string) => institutionGet<InstitutionTimetableEntry>(id, "timetable", "entries");
export async function createInstitutionTimetableEntry(institutionId: string, entry: { courseId: string; weekday: number; startsAt: string; endsAt: string; room?: string; staffId?: string }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; entry: { id: string; courseId: string; weekday: number; startsAt: string; endsAt: string; room?: string | null; staffId?: string | null } }>(`/api/institutions/${id}/timetable`, {
    method: "POST", body: JSON.stringify(entry),
  });
}
export async function deleteInstitutionTimetableEntry(institutionId: string, entryId: string) {
  const id = encodeURIComponent(institutionId), entry = encodeURIComponent(entryId);
  return request<{ success: boolean }>(`/api/institutions/${id}/timetable/${entry}`, { method: "DELETE" });
}
export const getInstitutionInvoices = (id: string) => institutionGet<InstitutionInvoice>(id, "finance", "invoices");

export type InstitutionEnrollment = { id: string; courseId: string; courseCode: string; courseTitle: string; sectionId?: string | null; sectionCode?: string | null; sectionName?: string | null; studentUserId: string; studentEmail: string; status: string; enrolledAt: string };
export type StudentAttendanceRow = { studentUserId: string; date: string; status: "present" | "absent" | "late" | "excused" };
export async function createInstitutionEnrollment(institutionId: string, courseId: string, studentUserId: string, sectionId?: string) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; enrollment: InstitutionEnrollment }>(`/api/institutions/${id}/enrollments`, {
    method: "POST", body: JSON.stringify({ courseId, studentUserId, sectionId: sectionId || "" }),
  });
}
export async function getInstitutionEnrollments(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; enrollments: InstitutionEnrollment[] }>(`/api/institutions/${id}/enrollments`);
  if (!result.success || !Array.isArray(result.enrollments)) throw new Error("Course enrollments could not be loaded.");
  return result.enrollments;
}
export async function getInstitutionCourseAttendance(institutionId: string, courseId: string) {
  const id = encodeURIComponent(institutionId), course = encodeURIComponent(courseId);
  const result = await request<{ success: boolean; attendance: StudentAttendanceRow[] }>(`/api/institutions/${id}/courses/${course}/attendance`);
  if (!result.success || !Array.isArray(result.attendance)) throw new Error("Student attendance could not be loaded.");
  return result.attendance;
}
export async function saveInstitutionCourseAttendance(institutionId: string, courseId: string, studentUserId: string, date: string, status: StudentAttendanceRow["status"]) {
  const id = encodeURIComponent(institutionId), course = encodeURIComponent(courseId);
  return request<{ success: boolean }>(`/api/institutions/${id}/courses/${course}/attendance`, {
    method: "POST", body: JSON.stringify({ studentUserId, date, status }),
  });
}

 
export type InstitutionAttendanceRosterRow = { studentUserId: string; studentEmail: string; studentNumber: string; attendanceStatus: StudentAttendanceRow["status"] | null };
export async function getInstitutionCourseAttendanceRoster(institutionId: string, courseId: string, date: string) {
  const id = encodeURIComponent(institutionId), course = encodeURIComponent(courseId);
  const result = await request<{ success: boolean; date: string; roster: InstitutionAttendanceRosterRow[] }>(`/api/institutions/${id}/courses/${course}/attendance/roster?date=${encodeURIComponent(date)}`);
  if (!result.success || !Array.isArray(result.roster)) throw new Error("The complete course roster could not be loaded.");
  return result.roster;
}
export async function saveInstitutionCourseAttendanceBulk(institutionId: string, courseId: string, date: string, records: Array<{ studentUserId: string; status: StudentAttendanceRow["status"] }>) {
  const id = encodeURIComponent(institutionId), course = encodeURIComponent(courseId);
  return request<{ success: boolean; savedCount: number; date: string }>(`/api/institutions/${id}/courses/${course}/attendance/bulk`, {
    method: "POST", body: JSON.stringify({ date, records }),
  });
}

export type InstitutionAdmission = {
  id: string; institutionId: string; studentUserId: string; studentEmail: string;
  status: "submitted" | "needs_correction" | "approved" | "rejected" | "withdrawn";
  reviewNote?: string | null; fullName: string; course: string; department: string;
  academicYear: string; admissionYear: string; studentNumber?: string | null;
  message?: string | null; consentVersion: string; consentedAt: string; createdAt: string;
};
export type InstitutionSchoolPost = { id: string; type: "homework" | "notice"; title: string; subject?: string | null; classLabel?: string | null; body: string; dueAt?: string | null; audience: "all" | "students" | "staff"; status: "published" | "archived"; createdAt: string; updatedAt: string };
export async function getInstitutionSchoolPosts(institutionId: string, type: "homework" | "notice" = "homework") {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; posts: InstitutionSchoolPost[]; canManage: boolean }>(`/api/institutions/${id}/school-posts?type=${type}`);
  if (!result.success || !Array.isArray(result.posts)) throw new Error("School updates could not be loaded.");
  return result;
}
export async function createInstitutionSchoolPost(institutionId: string, post: { type: "homework" | "notice"; title: string; subject?: string; classLabel?: string; body: string; dueAt?: string; audience: "all" | "students" | "staff" }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; post: InstitutionSchoolPost }>(`/api/institutions/${id}/school-posts`, { method: "POST", body: JSON.stringify(post) });
}
export async function archiveInstitutionSchoolPost(institutionId: string, postId: string) {
  const id = encodeURIComponent(institutionId), post = encodeURIComponent(postId);
  return request<{ success: boolean; status: "archived" }>(`/api/institutions/${id}/school-posts/${post}`, { method: "PATCH", body: JSON.stringify({ status: "archived" }) });
}

export type InstitutionExam = { id: string; title: string; academicYear: string; term?: string | null; registrationOpenAt?: string | null; registrationCloseAt?: string | null; startsAt: string; endsAt: string; feeClearanceRequired: number | boolean; status: "draft" | "registration_open" | "scheduled" | "marks_entry" | "published" | "cancelled" };
export type InstitutionExamSubject = { id: string; examId: string; subjectCode: string; title: string; examDate: string; startsAt: string; endsAt: string; venue?: string | null; totalMarksHundredths: number; passingMarksHundredths: number };
export type InstitutionExamRegistration = { id: string; examId: string; examTitle: string; rollNumber?: string | null; status: string; registeredAt: string };
export type InstitutionExamMark = { examId: string; subjectId: string; subjectTitle: string; marksHundredths: number; totalMarksHundredths: number; passingMarksHundredths: number };
export async function getInstitutionExaminations(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; exams: InstitutionExam[]; subjects: InstitutionExamSubject[]; registrations: InstitutionExamRegistration[]; marks: InstitutionExamMark[] }>(`/api/institutions/${id}/examinations`);
  if (!result.success || !Array.isArray(result.exams) || !Array.isArray(result.subjects) || !Array.isArray(result.registrations) || !Array.isArray(result.marks)) throw new Error("Examination data could not be loaded.");
  return result;
}
export async function registerForInstitutionExam(institutionId: string, examId: string) {
  const id = encodeURIComponent(institutionId), exam = encodeURIComponent(examId);
  return request<{ success: boolean; registration: { id: string; status: string } }>(`/api/institutions/${id}/examinations/${exam}/register`, { method: "POST", body: JSON.stringify({}) });
}
export async function createInstitutionExam(institutionId: string, exam: { title: string; academicYear: string; term?: string; registrationOpenAt?: string; registrationCloseAt?: string; startsAt: string; endsAt: string; feeClearanceRequired: boolean }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; exam: InstitutionExam }>(`/api/institutions/${id}/examinations`, { method: "POST", body: JSON.stringify(exam) });
}
export async function createInstitutionExamSubject(institutionId: string, examId: string, subject: { courseId?: string; subjectCode: string; title: string; examDate: string; startsAt: string; endsAt: string; venue?: string; totalMarks: number; passingMarks: number }) {
  const id = encodeURIComponent(institutionId), exam = encodeURIComponent(examId);
  return request<{ success: boolean; subject: InstitutionExamSubject }>(`/api/institutions/${id}/examinations/${exam}/subjects`, { method: "POST", body: JSON.stringify(subject) });
}
export async function updateInstitutionExamStatus(institutionId: string, examId: string, status: InstitutionExam["status"]) {
  const id = encodeURIComponent(institutionId), exam = encodeURIComponent(examId);
  return request<{ success: boolean; status: InstitutionExam["status"] }>(`/api/institutions/${id}/examinations/${exam}/status`, { method: "PATCH", body: JSON.stringify({ status }) });
}

export async function getInstitutionAdmissions(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean; applications: InstitutionAdmission[] }>(
    `/api/institutions/${id}/admission-requests`,
  );
  if (!result.success || !Array.isArray(result.applications)) throw new Error("Admission requests could not be loaded.");
  return result.applications;
}
export async function reviewInstitutionAdmission(institutionId: string, requestId: string, status: "approved" | "rejected" | "needs_correction", reviewNote = "") {
  const id = encodeURIComponent(institutionId), requestIdPath = encodeURIComponent(requestId);
  return request<{ success: boolean }>(`/api/institutions/${id}/admission-requests/${requestIdPath}`, {
    method: "PATCH", body: JSON.stringify({ status, reviewNote }),
  });
}

export type InstitutionStudentGuardian = {
  id: string; fullName: string; relationship: "parent" | "guardian" | "spouse" | "sibling" | "other";
  email?: string | null; phone?: string | null; isPrimary: boolean | number;
  createdAt?: string; updatedAt?: string;
};
export type InstitutionStudentStatusHistory = {
  id: string; fromStatus: string; toStatus: string; reason: string; changedAt: string; changedBy: string;
};
export type InstitutionStudentOffboardingSummary = {
  student: { studentNumber: string; department: string; program: string; academicYear: string; status: "active" | "graduated" | "suspended" | "withdrawn" };
  membershipStatus: "active" | "suspended";
  retentionStatus: "retained";
  automaticDeletion: false;
  records: { courseEnrollments: number; activeCourseEnrollments: number; withdrawnCourseEnrollments: number; attendance: number; feeInvoices: number; assessmentResults: number; reviewSubmissions: number; parentLinks: number; activeParentLinks: number; revokedParentLinks: number };
  history: Array<{ id: string; createdAt: string; details: { status?: string; courseEnrollmentsWithdrawn?: number; parentLinksRevoked?: number; fileConsentsRevoked?: number } }>;
};
export async function getStudentOffboardingSummary(institutionId: string, studentUserId: string) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  const result = await request<{ success: boolean } & InstitutionStudentOffboardingSummary>(`/api/institutions/${id}/students/${student}/offboarding`);
  if (!result.success || !result.student) throw new Error("Student offboarding summary could not be loaded.");
  return result;
}
export async function saveInstitutionStudentProfile(institutionId: string, studentUserId: string, profile: { studentNumber?: string; department?: string; program?: string; academicYear?: string; status: "active" | "graduated" | "suspended" | "withdrawn"; statusReason?: string }) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  return request<{ success: boolean }>(`/api/institutions/${id}/students/${student}`, {
    method: "PUT", body: JSON.stringify(profile),
  });
}
export async function getStudentGuardians(institutionId: string, studentUserId: string) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  const result = await request<{ success: boolean; guardians: InstitutionStudentGuardian[]; canManage: boolean }>(
    `/api/institutions/${id}/students/${student}/guardians`,
  );
  if (!result.success || !Array.isArray(result.guardians)) throw new Error("Guardian contacts could not be loaded.");
  return result;
}
export async function saveStudentGuardian(institutionId: string, studentUserId: string, guardian: Omit<InstitutionStudentGuardian, "id" | "createdAt" | "updatedAt">, guardianId?: string) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  const path = `/api/institutions/${id}/students/${student}/guardians${guardianId ? "/" + encodeURIComponent(guardianId) : ""}`;
  return request<{ success: boolean; guardian: InstitutionStudentGuardian }>(path, {
    method: guardianId ? "PATCH" : "POST", body: JSON.stringify(guardian),
  });
}
export async function deleteStudentGuardian(institutionId: string, studentUserId: string, guardianId: string) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId), guardian = encodeURIComponent(guardianId);
  return request<{ success: boolean }>(`/api/institutions/${id}/students/${student}/guardians/${guardian}`, { method: "DELETE" });
}
export async function getStudentStatusHistory(institutionId: string, studentUserId: string) {
  const id = encodeURIComponent(institutionId), student = encodeURIComponent(studentUserId);
  const result = await request<{ success: boolean; history: InstitutionStudentStatusHistory[] }>(
    `/api/institutions/${id}/students/${student}/status-history`,
  );
  if (!result.success || !Array.isArray(result.history)) throw new Error("Student status history could not be loaded.");
  return result.history;
}


export type SmartFillSuggestion = {
  fieldKey: string;
  value: string;
  source: string;
  status: string;
  confidence: number;
  eligible: boolean;
  note: string;
  documentId?: string;
};

export async function getSmartFillSchema() {
  return request<{ success: boolean; consentVersion: string; confidenceThreshold: number; fields: string[] }>("/api/smartfill/schema");
}

export async function grantSmartFillConsent(formId: string, fields: string[], sources: string[]) {
  return request<{ success: boolean; consentedAt: number; fields: string[]; sources: string[] }>("/api/smartfill/consent", {
    method: "POST",
    body: JSON.stringify({ formId, fields, sources, consent: true }),
  });
}

export async function revokeSmartFillConsent(formId: string) {
  return request<{ success: boolean; revoked: boolean }>(`/api/smartfill/consent/${encodeURIComponent(formId)}`, { method: "DELETE" });
}

export async function saveSmartFillManualData(fields: Record<string, string>) {
  return request<{ success: boolean; fieldKeys: string[] }>("/api/smartfill/data", {
    method: "PUT",
    body: JSON.stringify({ fields }),
  });
}

export async function getSmartFillSuggestions(formId: string) {
  return request<{ success: boolean; suggestions: SmartFillSuggestion[]; confidenceThreshold: number }>(
    `/api/smartfill/suggestions?formId=${encodeURIComponent(formId)}`,
  );
}

export async function acknowledgeSmartFillReview(formId: string, fieldKeys: string[]) {
  return request<{ success: boolean; recorded: boolean; reviewToken: string; expiresAt: number }>("/api/smartfill/review", {
    method: "POST",
    body: JSON.stringify({ formId, fieldKeys }),
  });
}


export type InstitutionWorkItem = {
  id: string; department: string; title: string; details: string;
  assignedTo: string; assigneeEmail: string; createdBy: string; creatorEmail: string;
  status: "pending" | "in_progress" | "completed" | "approved" | "returned" | "cancelled";
  dueAt?: string | null; reviewNote?: string | null; canApprove: boolean;
  createdAt: string; updatedAt: string;
};
export type InstitutionDepartmentAssignment = {
  id: string; userId: string; email: string; department: string; title: string;
  responsibilities: string; permissionsJson: string; status: string;
};
export type InstitutionOperations = {
  role: string; currentUserId: string; assignments: InstitutionDepartmentAssignment[];
  tasks: InstitutionWorkItem[]; integrations: unknown[]; staff: unknown[];
};
export async function getInstitutionOperations(institutionId: string) {
  const id = encodeURIComponent(institutionId);
  const result = await request<{ success: boolean } & InstitutionOperations>(`/api/institutions/${id}/operations`);
  if (!result.success || !Array.isArray(result.tasks)) throw new Error("Institution tasks could not be loaded.");
  return result;
}
export async function createInstitutionWorkItem(institutionId: string, task: { department: string; title: string; details: string; assignedTo: string; dueAt?: string }) {
  const id = encodeURIComponent(institutionId);
  return request<{ success: boolean; id: string }>(`/api/institutions/${id}/work-items`, {
    method: "POST", body: JSON.stringify(task),
  });
}
export async function updateInstitutionWorkItem(institutionId: string, workId: string, status: "in_progress" | "completed" | "approved" | "returned", reviewNote = "") {
  const id = encodeURIComponent(institutionId), item = encodeURIComponent(workId);
  return request<{ success: boolean }>(`/api/institutions/${id}/work-items/${item}`, {
    method: "PATCH", body: JSON.stringify({ status, reviewNote }),
  });
}


export type ScholarshipProgram = { id:string; institutionId:string; title:string; description:string; eligibility:string; awardAmountPaise:number; deadline:string; status:string };
export type ScholarshipApplication = { id:string; programId:string; institutionId:string; studentUserId:string; academicYear:string; status:string; programTitle:string; studentNote:string; reviewNote:string; documents:Array<{id:string;name:string}>; createdAt:string };
export async function getInstitutionScholarshipWorkspace(institutionId:string){
  const result=await request<{success:boolean;membershipRole:string;programs:ScholarshipProgram[];applications:ScholarshipApplication[]}>(`/api/institutions/scholarship-workspace?institutionId=${encodeURIComponent(institutionId)}`);
  if(!result.success) throw new Error("Scholarship workspace could not be loaded.");
  return result;
}
export async function publishInstitutionScholarship(institutionId:string, program:{title:string;description:string;eligibility:string;awardAmount:string;deadline:string}){
  return request<{success:boolean;program:ScholarshipProgram}>("/api/institutions/scholarship-programs",{method:"POST",body:JSON.stringify({...program,institutionId,awardAmount:Number(program.awardAmount)})});
}
export async function applyForInstitutionScholarship(programId:string,payload:{academicYear:string;studentNote:string;documentIds:string[];consent:boolean}){
  return request<{success:boolean;application:ScholarshipApplication}>(`/api/institutions/scholarship-programs/${encodeURIComponent(programId)}/applications`,{method:"POST",body:JSON.stringify(payload)});
}
export async function reviewInstitutionScholarship(applicationId:string,status:"approved"|"rejected"|"needs_correction",reviewNote:string){
  return request<{success:boolean}>(`/api/institutions/scholarship-applications/${encodeURIComponent(applicationId)}`,{method:"PATCH",body:JSON.stringify({status,reviewNote})});
}
export async function withdrawInstitutionScholarship(applicationId:string){
  return request<{success:boolean;status:string}>(`/api/institutions/scholarship-applications/${encodeURIComponent(applicationId)}`,{method:"DELETE"});
}
export type HostelApplicationMobile={id:string;institutionId:string;institutionName:string;studentUserId?:string;academicYear:string;stayType:string;roomPreference:string;studentNote:string;status:string;reviewNote?:string;allocationId?:string|null;bedLabel?:string|null;roomNumber?:string|null;buildingName?:string|null};
export type HostelRoomMobile={id:string;institutionId:string;buildingId:string;buildingName:string;roomNumber:string;roomType:string;capacity:number;availableBeds:number;status:string};
export async function getMyHostelApplications(){return request<{success:boolean;applications:HostelApplicationMobile[]}>("/api/institutions/my-hostel-applications");}
export async function getHostelReviewQueue(institutionId:string){return request<{success:boolean;applications:HostelApplicationMobile[]}>(`/api/institutions/hostel-review-queue?institutionId=${encodeURIComponent(institutionId)}`);}
export async function getHostelInventory(institutionId:string){return request<{success:boolean;buildings:Array<{id:string;institutionId:string;name:string}>;rooms:HostelRoomMobile[]}>(`/api/institutions/hostel-inventory?institutionId=${encodeURIComponent(institutionId)}`);}
export async function submitHostelApplication(payload:{institutionId:string;academicYear:string;stayType:"new_admission"|"renewal";roomPreference:"no_preference"|"single"|"shared";studentNote:string;consent:boolean}){return request<{success:boolean;application:HostelApplicationMobile}>("/api/institutions/hostel-applications",{method:"POST",body:JSON.stringify(payload)});}
export async function reviewHostelApplication(id:string,status:"approved"|"rejected"|"needs_correction",reviewNote:string){return request<{success:boolean}>(`/api/institutions/hostel-applications/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({status,reviewNote})});}
export async function allocateHostelBed(id:string,roomId:string){return request<{success:boolean}>(`/api/institutions/hostel-applications/${encodeURIComponent(id)}/allocation`,{method:"POST",body:JSON.stringify({roomId})});}

export type HostelMaintenanceMobile={id:string;institutionId:string;studentUserId:string;studentEmail:string;roomNumber:string;buildingName:string;category:string;description:string;priority:string;status:string;reviewNote?:string;createdAt:string;resolvedAt?:string|null};
export async function getHostelMaintenance(institutionId:string){return request<{success:boolean;requests:HostelMaintenanceMobile[];canSubmit?:boolean}>(`/api/institutions/hostel-maintenance?institutionId=${encodeURIComponent(institutionId)}`);}
export async function submitHostelMaintenance(payload:{institutionId:string;category:string;priority:"low"|"normal"|"high"|"urgent";description:string}){return request<{success:boolean;request:HostelMaintenanceMobile}>("/api/institutions/hostel-maintenance",{method:"POST",body:JSON.stringify(payload)});}
export async function createHostelBuilding(institutionId:string,name:string){return request<{success:boolean}>("/api/institutions/hostel-buildings",{method:"POST",body:JSON.stringify({institutionId,name})});}
export async function createHostelRoom(institutionId:string,room:{buildingId:string;roomNumber:string;roomType:"single"|"shared"|"dormitory";capacity:number;manualOccupiedBeds:number}){return request<{success:boolean}>("/api/institutions/hostel-rooms",{method:"POST",body:JSON.stringify({...room,institutionId})});}

export type AdmissionInstitution={id:string;name:string};
export type StudentAdmissionApplication={id:string;institutionId:string;institutionName:string;status:string;reviewNote?:string;createdAt:string;updatedAt:string;fullName:string;course:string;department:string;academicYear:string;admissionYear:string;studentNumber?:string;message?:string};
export async function getAdmissionInstitutions(){return request<{success:boolean;institutions:AdmissionInstitution[]}>("/api/admissions/institutions");}
export async function getMyAdmissionApplications(){return request<{success:boolean;applications:StudentAdmissionApplication[]}>("/api/admissions/mine");}
export async function submitStudentAdmission(payload:{institutionId:string;fullName:string;studentNumber:string;department:string;course:string;academicYear:string;admissionYear:string;message:string;consent:boolean}){return request<{success:boolean;application:StudentAdmissionApplication}>("/api/admissions/applications",{method:"POST",body:JSON.stringify(payload)});}
export async function withdrawStudentAdmission(id:string){return request<{success:boolean;status:string}>(`/api/admissions/applications/${encodeURIComponent(id)}`,{method:"DELETE"});}

export type InstitutionCalendarEventMobile={id:string;title:string;category:string;description?:string;startsAt:string;endsAt:string;allDay:boolean;location?:string;audience:string;status:string};
export async function getInstitutionCalendar(institutionId:string){return request<{success:boolean;events:InstitutionCalendarEventMobile[];canManage:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/calendar`);}
export type InstitutionLibraryBookMobile={id:string;accessionNumber:string;title:string;author:string;category?:string;availableCopies:number;totalCopies:number;shelfLocation?:string;status:string};
export type InstitutionLibraryReservationMobile={id:string;bookId:string;status:string;createdAt:string};
export async function getInstitutionLibrary(institutionId:string){return request<{success:boolean;books:InstitutionLibraryBookMobile[];loans:Array<{id:string;title:string;dueAt:string;status:string}>;reservations:InstitutionLibraryReservationMobile[]}>(`/api/institutions/${encodeURIComponent(institutionId)}/library`);}
export async function reserveInstitutionLibraryBook(institutionId:string,bookId:string){return request<{success:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/library/reservations`,{method:"POST",body:JSON.stringify({bookId})});}
export type InstitutionGrievanceMobile={id:string;ticketNumber:number;studentUserId:string;studentEmail?:string;category:string;subject:string;description:string;priority:string;status:string;slaDueAt:string;resolution?:string;createdAt:string};
export type InstitutionGrievanceMessageMobile={id:string;senderUserId:string;message:string;createdAt:string};
export async function getInstitutionGrievances(institutionId:string){return request<{success:boolean;grievances:InstitutionGrievanceMobile[]}>(`/api/institutions/${encodeURIComponent(institutionId)}/grievances`);}
export async function createInstitutionGrievance(institutionId:string,body:{category:string;subject:string;description:string;priority:"low"|"normal"|"high"|"urgent"}){return request<{success:boolean;grievance:{id:string;ticketNumber:number;status:string}}>(`/api/institutions/${encodeURIComponent(institutionId)}/grievances`,{method:"POST",body:JSON.stringify(body)});}
export async function getInstitutionGrievanceMessages(institutionId:string,id:string){return request<{success:boolean;messages:InstitutionGrievanceMessageMobile[]}>(`/api/institutions/${encodeURIComponent(institutionId)}/grievances/${encodeURIComponent(id)}/messages`);}
export async function sendInstitutionGrievanceReply(institutionId:string,id:string,message:string){return request<{success:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/grievances/${encodeURIComponent(id)}/messages`,{method:"POST",body:JSON.stringify({message})});}
export async function updateInstitutionGrievance(institutionId:string,id:string,status:"in_progress"|"resolved"|"closed",resolution:string){return request<{success:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/grievances/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({status,resolution})});}
export type InstitutionCounterMobile={id:string;department:string;name:string;status:string;waiting_count:number;current_token?:number|null;estimatedWaitMinutes:number|null;averageServiceMinutes:number|null;serviceTimeSampleCount:number};
export type InstitutionTransportAssignmentMobile={id:string;studentUserId:string;studentEmail:string;routeId:string;routeName:string;routeCode:string;stopId:string;stopName:string;pickupTime?:string|null;dropTime?:string|null;feePaise:number;academicYear:string;status:string;effectiveFrom:string;registrationNumber:string;vehicleType:string;driverName:string;driverPhone?:string|null;attendantName?:string|null;attendantPhone?:string|null};
export async function getInstitutionTransport(institutionId:string){return request<{success:boolean;vehicles:Array<{id:string;registrationNumber:string;vehicleType:string;capacity:number;status:string}>;routes:Array<{id:string;routeCode:string;routeName:string;registrationNumber:string;vehicleType:string;capacity:number;driverName:string;driverPhone?:string|null;status:string;assignedCount:number;vehicleAssignedCount:number}>;stops:Array<{id:string;routeId:string;stopName:string;sequence:number;pickupTime?:string|null;dropTime?:string|null;feePaise:number;status:string}>;assignments:InstitutionTransportAssignmentMobile[];canManage:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/transport`);}
export type InstitutionQueueTokenMobile={id:string;counterId:string;department:string;counterName:string;tokenNumber:number;purpose:string;status:string;createdAt:string;estimatedWaitMinutes:number|null};
export type InstitutionQueueNotificationMobile={id:string;notificationType:string;title:string;body:string;status:"delivered_in_app"|"read";createdAt:string;readAt?:string|null};
export type InstitutionServiceAppointmentMobile={id:string;counterId:string;department:string;counterName:string;scheduledFor:string;purpose:string;status:string;reviewNote?:string};
export async function getInstitutionQueue(institutionId:string){return request<{success:boolean;counters:InstitutionCounterMobile[];tokens:InstitutionQueueTokenMobile[];notifications:InstitutionQueueNotificationMobile[]}>(`/api/institutions/${encodeURIComponent(institutionId)}/queue`);}
export async function markInstitutionQueueNotificationRead(institutionId:string,notificationId:string){return request<{success:boolean;status:string;readAt?:string}>(`/api/institutions/${encodeURIComponent(institutionId)}/queue/notifications/${encodeURIComponent(notificationId)}`,{method:"PATCH",body:JSON.stringify({})});}
export async function createInstitutionQueueToken(institutionId:string,counterId:string,purpose:string){return request<{success:boolean;token:InstitutionQueueTokenMobile}>(`/api/institutions/${encodeURIComponent(institutionId)}/queue/counters/${encodeURIComponent(counterId)}/tokens`,{method:"POST",body:JSON.stringify({purpose})});}
export async function getInstitutionAppointments(institutionId:string){return request<{success:boolean;appointments:InstitutionServiceAppointmentMobile[];canBook:boolean;canManage:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/appointments`);}
export async function createInstitutionAppointment(institutionId:string,payload:{counterId:string;scheduledFor:string;purpose:string}){return request<{success:boolean}>(`/api/institutions/${encodeURIComponent(institutionId)}/appointments`,{method:"POST",body:JSON.stringify(payload)});}

export async function updateInstitutionAppointment(institutionId:string,id:string,status:"confirmed"|"rejected"|"completed"|"no_show"|"cancelled",reviewNote=""){return request<{success:boolean;status:string}>(`/api/institutions/${encodeURIComponent(institutionId)}/appointments/${encodeURIComponent(id)}`,{method:"PATCH",body:JSON.stringify({status,reviewNote})});}
