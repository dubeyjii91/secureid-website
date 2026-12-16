import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const api = await readFile(new URL("../src/api.ts", import.meta.url), "utf8");
const screen = await readFile(new URL("../app/smartfill.tsx", import.meta.url), "utf8");
const server = await readFile(new URL("../../server/smartfill.js", import.meta.url), "utf8");

test("native SmartFill API methods match the authenticated server contract", () => {
  assert.ok(api.includes('"/api/smartfill/schema"'));
  assert.ok(api.includes('"/api/smartfill/consent"'));
  assert.ok(api.includes('"/api/smartfill/data"'));
  assert.ok(api.includes('/api/smartfill/suggestions?formId='));
  assert.ok(api.includes('"/api/smartfill/review"'));
  assert.ok(api.includes('`/api/smartfill/consent/${encodeURIComponent(formId)}`'));
  assert.ok(server.includes('app.post("/api/smartfill/consent"'));
  assert.ok(server.includes('app.delete("/api/smartfill/consent/:formId"'));
  assert.ok(server.includes('app.put("/api/smartfill/data"'));
  assert.ok(server.includes('app.get("/api/smartfill/suggestions"'));
  assert.ok(server.includes('app.post("/api/smartfill/review"'));
});

test("mobile SmartFill requires explicit consent and does not silently enable Vault OCR", () => {
  assert.ok(screen.includes('["identity", "manual"]'));
  assert.ok(screen.includes("Grant explicit consent"));
  assert.ok(screen.includes("Revoke consent"));
  assert.equal(screen.includes('"vault_ocr"'), false);
});

test("mobile SmartFill never auto-submits a form and requires an explicit review action", () => {
  assert.ok(screen.includes("Nothing is submitted automatically"));
  assert.ok(screen.includes("onPress={confirmReview}"));
  assert.ok(screen.includes("acknowledgeSmartFillReview(FORM_ID, keys)"));
  assert.equal(screen.includes("submitForm("), false);
});
