import { chromium } from "playwright";

const baseURL = process.env.BASE_URL || "http://127.0.0.1:4173";
const browser = await chromium.launch({ headless: true });
const now = new Date().toISOString();
const json = (body, status = 200) => ({ status, contentType: "application/json", body: JSON.stringify(body) });
const empty = {
  success: true, requests: [], submissions: [], memberships: [],
  students: [], staff: [], invoices: [], payments: [], refunds: [],
  courses: [], enrollments: [], sections: [], assessments: [], entries: [],
  events: [], posts: [], items: [], tickets: [], grievances: [], books: [],
  loans: [], certificates: [], requests: [], queue: [], counters: [],
  leaves: [], attendance: [], results: [], exams: [], reports: [],
  canManage: true, canReview: true, canRequest: true,
  overview: { students: 0, staff: 0, courses: 0, collectedPaise: 0 },
  summary: { students: 0, staff: 0, courses: 0, collectedPaise: 0 }
};

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const pageErrors = [];
  const apiFailures = [];
  const apiTrace = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("request", request => { if (new URL(request.url()).pathname.startsWith("/api/")) apiTrace.push("-> " + request.method() + " " + new URL(request.url()).pathname); });
  page.on("response", response => { if (new URL(response.url()).pathname.startsWith("/api/")) apiTrace.push("<- " + response.status() + " " + new URL(response.url()).pathname); });

  await page.route("**/api/**", async route => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === "/api/auth/csrf" && method === "GET") {
      return route.fulfill({ ...json({ success: true }), headers: { "set-cookie": "secureid.csrf=synthetic-school-admin-token; Path=/; SameSite=Lax" } });
    }
    if (path === "/api/auth/session" && method === "GET") {
      return route.fulfill(json({ user: { email: "principal@secureid.test", role: "user", mfaVerified: true }, wallet: { risk: 0, locked: false } }));
    }
    if (path === "/api/college-pilot/requests" && method === "GET") return route.fulfill(json({ requests: [] }));
    if (path === "/api/institutions/memberships" && method === "GET") {
      return route.fulfill(json({ memberships: [{ institutionId: "qa-school-150", institutionName: "SecureID QA School", role: "institution_admin", status: "active", joinedAt: now }] }));
    }
    if (path === "/api/institutions/review-queue" && method === "GET") return route.fulfill(json({ submissions: [] }));
    if (path === "/api/institutions/qa-school-150/admission-requests" && method === "GET") return route.fulfill(json({success:true,applications:[{id:"synthetic-admission-1",institutionId:"qa-school-150",studentUserId:"synthetic-student",studentEmail:"applicant@secureid.test",fullName:"Synthetic Applicant",course:"Class 3",department:"Primary",academicYear:"2026-2027",admissionYear:"2026",studentNumber:"QA-003",message:"Synthetic browser test",status:"submitted",consentVersion:"admissions-v1",consentedAt:now,createdAt:now,updatedAt:now}]}));
    if (path === "/api/institutions/qa-school-150/partnership-status" && method === "GET") return route.fulfill(json({
      institution: { id: "qa-school-150", name: "SecureID QA School" },
      profile: { identityStatus: "pending", representativeStatus: "pending", agreementStatus: "draft", paymentStatus: "not_required", connectionMode: "dashboard", connectionStatus: "not_connected", notes: "" },
      subscription: { planKey: "school-pilot", status: "pilot", startsAt: null, endsAt: null },
      members: { total: 1, active: 1 },
      readiness: { identityVerified: false, representativeVerified: false, agreementSigned: false, subscriptionCleared: true, canConnect: false, connected: false },
      evidence: [], audit: []
    }));

    if (method === "GET") return route.fulfill(json({
      ...empty,
      students: [], staff: [], invoices: [], courses: [], enrollments: [],
      sections: [], assessments: [], entries: [], events: [], posts: [],
      overview: { students: 0, staff: 0, courses: 0, collectedPaise: 0 }
    }));

    apiFailures.push(method + " " + path);
    return route.fulfill(json({ message: "Unexpected write in read-only acceptance test: " + method + " " + path }, 405));
  });

  const response = await page.goto(baseURL, { waitUntil: "networkidle" });
  if (!response?.ok()) throw new Error("Preview homepage did not return HTTP 200.");
  await page.getByRole("button", { name: /Continue securely/i }).click();
  await page.getByRole("button", { name: "School / College Management" }).click();
  await page.getByRole("heading", { name: "Institution Admin Dashboard" }).waitFor({ timeout: 8000 }).catch(async () => {
    throw new Error("Principal dashboard did not render. Page text: " + (await page.locator("body").innerText()).slice(0, 3500) + "\\nAPI trace: " + apiTrace.join(" | "));
  });
  await page.getByRole("heading", { name: "Your school / college memberships" }).waitFor({ timeout: 5000 }).catch(async () => {
    throw new Error("Institution membership panel did not render. Page text: " + (await page.locator("body").innerText()).slice(0, 3500) + "\\nAPI trace: " + apiTrace.join(" | "));
  });
  await page.getByRole("heading", { name: "SecureID QA School", exact: true }).waitFor();

  const modules = [
    ["Student Management", "Student Management"],
    ["Admission Review", "Admission applications"],
    ["Staff Management", "Staff Management"],
    ["Academics", "Academics"],
    ["Homework & Assignments", "Homework & Assignments"],
    ["Notices & Circulars", "Notices & Circulars"],
    ["Finance & Fees", "Finance & Fees"],
    ["Service Queue", "Service Queue"],
    ["Library", "Library"],
    ["Academic Calendar", "Academic Calendar"],
    ["Examinations", "Examinations"],
    ["Grievances & Helpdesk", "Grievances & Helpdesk"],
    ["Certificates", "Certificates"],
    ["Reports & Exports", "Reports & Exports"],
    ["HR & Staff Operations", "HR & Staff Operations"]
  ];

  for (const [label, heading] of modules) {
    await page.getByRole("button", { name: new RegExp(label.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")) }).first().click();
    if (label === "HR & Staff Operations") { await page.getByRole("heading", { name: "Link staff accounts", exact: true }).waitFor({ state: "visible", timeout: 5000 }); } else if (label === "Admission Review") { await page.getByRole("heading", { name: "Admission applications", exact: true }).waitFor({ state: "visible", timeout: 5000 }); } else { await page.locator("h2").filter({ hasText: heading }).first().waitFor({ state: "visible", timeout: 5000 }); }
    if (label === "Student Management") { await page.getByRole("heading", { name: "Enroll existing SecureID accounts", exact: true }).waitFor({ state: "visible", timeout: 5000 }); await page.getByLabel("Student account emails").waitFor({ state: "visible" }); }
  }

  if (pageErrors.length) throw new Error("Browser JavaScript errors: " + pageErrors.join("; "));
  if (apiFailures.length) throw new Error("Unexpected API writes: " + apiFailures.join("; "));
  console.log("PASS synthetic Institution Admin school-module acceptance smoke: principal dashboard, institution membership, and all 15 academic/administrative module workspaces opened without browser errors. Read-only synthetic data only; not a live institution acceptance test.");
} finally {
  await browser.close();
}
