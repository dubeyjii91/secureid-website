import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const screen = await readFile(new URL("../app/smartfill.tsx", import.meta.url), "utf8");
const server = await readFile(new URL("../../server/smartfill.js", import.meta.url), "utf8");

test("native SmartFill API methods match the authenticated server contract", () => {
  assert.match(api, /getSmartFillSchema[\\s\\S]*?request<[^>]+>\\("\\/api\\/smartfill\\/schema"\\)/);
  assert.match(api, /grantSmartFillConsent[\\s\\S]*?request<[^>]+>\\("\\/api\\/smartfill\\/consent"[\\s\\S]*?method: "POST"/);
  assert.match(server, /app\\.post\\("\\/api\\/smartfill\\/consent"/);
  assert.match(api, /revokeSmartFillConsent[\\s\\S]*?request<[^>]+>\\(\x60\\/api\\/smartfill\\/consent\\/\\$\\{encodeURIComponent\\(formId\\)\\}\\x60, \\{ method: "DELETE" \\}\\)/);
  assert.match(server, /app\\.delete\\("\\/api\\/smartfill\\/consent\\/:formId"/);
  assert.match(api, /saveSmartFillManualData[\\s\\S]*?request<[^>]+>\\("\\/api\\/smartfill\\/data"[\\s\\S]*?method: "PUT"/);
  assert.match(server, /app\\.put\\("\\/api\\/smartfill\\/data"/);
  assert.match(api, /getSmartFillSuggestions[\\s\\S]*?\\/api\\/smartfill\\/suggestions\\?formId=/);
  assert.match(server, /app\\.get\\("\\/api\\/smartfill\\/suggestions"/);
  assert.match(api, /acknowledgeSmartFillReview[\\s\\S]*?request<[^>]+>\\("\\/api\\/smartfill\\/review"[\\s\\S]*?method: "POST"/);
  assert.match(server, /app\\.post\\("\\/api\\/smartfill\\/review"/);
});

test("mobile SmartFill requires explicit consent and does not silently enable Vault OCR", () => {
  assert.match(screen, /grantSmartFillConsent\\(FORM_ID, FIELDS\\.map\\(\\(\\[key\\]\\) => key\\), \\["identity", "manual"\\]\\)/);
  assert.match(screen, /Grant explicit consent/);
  assert.match(screen, /Revoke consent/);
  assert.doesNotMatch(screen, /"vault_ocr"/);
});

test("mobile SmartFill never auto-submits a form and requires an explicit review action", () => {
  assert.match(screen, /Nothing is submitted automatically/);
  assert.match(screen, /onPress=\\{confirmReview\\}/);
  assert.match(screen, /acknowledgeSmartFillReview\\(FORM_ID, keys\\)/);
  assert.doesNotMatch(screen, /fetch\\([^)]*method:\\s*["']POST["'][^)]*submit/i);
});
