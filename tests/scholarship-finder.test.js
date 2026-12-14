import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const app = read("../src/App.jsx");
const main = read("../src/main.jsx");
const finder = read("../src/ScholarshipFinder.jsx");
const collegeScholarships = read("../src/ScholarshipManagement.jsx");

test("Scholarship Finder is available as a first-class authenticated workspace", () => {
  assert.ok(app.includes('lazy(() => import("./ScholarshipFinder.jsx"))'));
  assert.ok(app.includes('["scholarships", "Scholarship finder", "graduation"]'));
  assert.ok(app.includes('page === "scholarships"'));
  assert.ok(main.includes('import "./secureid-global-product-ui.css"'));
});

test("government scholarship discovery links point only to official portals", () => {
  const portalUrls = Array.from(finder.matchAll(/^\s*(?:url|secondaryUrl):\s*"([^"]+)"/gm), match => match[1]);
  assert.deepEqual(portalUrls, [
    "https://pmsonline.bihar.gov.in/2026-27/pms/pms_online/Default.aspx",
    "https://scstpmsonline.bihar.gov.in/2026-27/pms/pms_online/",
    "https://ekalyan.cgg.gov.in/",
    "https://scholarships.gov.in/Students",
    "https://scholarships.gov.in/All-Scholarships"
  ]);
  assert.match(finder, /Check current notice/);
  assert.match(finder, /not a government eligibility decision/);
  assert.match(finder, /does not collect your portal password or OTP/);
  assert.match(finder, /never guarantees selection, award or payment/);
  assert.match(finder, /30 November 2026/);
  assert.match(finder, /2026–27 window closed/);
  assert.match(finder, /No reliable closing date confirmed/);
  assert.match(finder, /NATIONAL_SCHEMES/);
  assert.match(finder, /schemeMatches/);
  assert.match(finder, /PM-USP Central Sector Scheme/);
  assert.match(finder, /PM YASASVI/);
  assert.match(finder, /official scheme guidelines/);
});

test("scheme pre-check uses explicit three-state conditions and published thresholds", () => {
  assert.match(finder, /function evaluatePmUsp/);
  assert.match(finder, /function evaluateYasasvi/);
  assert.match(finder, /function summarizeEligibility/);
  assert.match(finder, /numericThresholdStatus\(profile\.annualIncome, 450000/);
  assert.match(finder, /numericThresholdStatus\(profile\.annualIncome, 250000, \(value, threshold\) => value < threshold\)/);
  assert.match(finder, /numericThresholdStatus\(profile\.classXiiPercentile, 80/);
  assert.match(finder, /Not enrolled in a diploma course/);
  assert.match(finder, /No drop year after Class XII/);
  assert.match(finder, /Not receiving another scholarship or fee reimbursement/);
  assert.match(finder, /Top Class Schools list/);
  assert.match(finder, /Check live NSP notice · state-specific/);
  assert.match(finder, /Rajasthan, Keralam and Karnataka/);
  assert.match(finder, /Number\.isFinite/);
  assert.match(finder, /not percentage marks/);
  assert.match(finder, /does not save income or academic answers/);
  assert.match(finder, /PM_USP_CSSS_guidelines_updated\.pdf/);
  assert.match(finder, /pm-yasasvi/);
  assert.match(finder, /needs information or official verification|More information or official verification needed/);
  assert.match(finder, /Merit ranking and official school\/institute verification still apply/);
});

test("Scholarship Finder supports discovery answers and a non-submitting preparation checklist", () => {
  assert.match(finder, /useMemo/);
  assert.match(finder, /setDomicile/);
  assert.match(finder, /setLevel/);
  assert.match(finder, /setCategory/);
  assert.match(finder, /CHECKLIST/);
  assert.match(finder, /stays only in this open page/);
  assert.ok(finder.includes('new CustomEvent("secureid:navigate", { detail: "documents" })'));
  assert.match(finder, /fetch\("\/api\/scholarships\/applications"/);
  assert.match(finder, /reported by you, not verified or synced/i);
  assert.match(finder, /reported by you, not verified or synced/);
  assert.match(finder, /will not enter portal passwords, OTPs, Aadhaar numbers, bank details or PINs/i);
});

test("institution workspace scholarship management is explicitly limited to partner programs", () => {
  assert.match(collegeScholarships, /published by an institution/i);
  assert.match(collegeScholarships, /not e-Kalyan|not.*government/i);
});

test("global layout fixes load before the final premium-neutral theme and shared sizing layer", () => {
  assert.ok(main.includes('import "./secureid-design-system.css"'));
  assert.ok(main.includes('import "./secureid-dashboard-workspaces.css"'));
  assert.ok(main.includes('import "./secureid-consistent-sizing.css"'));
  assert.ok(main.includes('import "./scholarship-finder.css"'));
  assert.ok(main.includes('import "./secureid-final-polish.css"'));
  assert.ok(!read("../src/App.jsx").includes("secureid-global-product-ui.css"));

  const appModule = main.indexOf("import App from './App.jsx'");
  const layoutLayer = main.indexOf('import "./secureid-global-product-ui.css"');
  const premiumTheme = main.indexOf('import "./secureid-premium-neutral.css"');
  const sizingLayer = main.indexOf('import "./secureid-consistent-sizing.css"');
  const finderLayer = main.indexOf('import "./scholarship-finder.css"');
  const finalPolishLayer = main.indexOf('import "./secureid-final-polish.css"');
  assert.ok(appModule >= 0 && appModule < layoutLayer);
  assert.ok(layoutLayer < premiumTheme);
  assert.ok(premiumTheme < sizingLayer);
  assert.ok(sizingLayer < finderLayer);
  assert.ok(finderLayer < finalPolishLayer);
});
