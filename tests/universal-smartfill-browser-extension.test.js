import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("Universal SmartFill extension requests only user-triggered browser permissions", () => {
  const manifest = JSON.parse(read("browser-extension/manifest.json"));
  assert.deepEqual(manifest.permissions.sort(), ["activeTab", "scripting", "storage"]);
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.host_permissions, undefined);
});

test("SecureID export requires a separate consent and an acknowledged SmartFill review", () => {
  const component = read("src/SmartFill.jsx");
  assert.match(component, /browserShareConsent/);
  assert.match(component, /!reviewAcknowledged/);
  assert.match(component, /SECUREID_SMARTFILL_EXPORT/);
  assert.match(component, /eligible && item\.value/);
});

test("third-party assistant excludes high-risk controls and never submits a form", () => {
  const content = read("browser-extension/content.js");
  assert.match(content, /password/);
  assert.match(content, /captcha/);
  assert.match(content, /credit\.\?card/);
  assert.match(content, /type="file"/);
  assert.doesNotMatch(content, /\.submit\s*\(/);
  assert.doesNotMatch(content, /requestSubmit\s*\(/);
});

test("browser session data is time-limited and scoped to approved SecureID origins", () => {
  const background = read("browser-extension/background.js");
  assert.match(background, /SESSION_TTL_MS = 15 \* 60 \* 1000/);
  assert.match(background, /TRUSTED_SECUREID_ORIGINS/);
  assert.match(background, /chrome\.storage\.session/);
  assert.match(background, /eligible === true/);
});

test("document uploads require an explicit file and respect native upload constraints", () => {
  const content = read("browser-extension/content.js");
  const docs = read("browser-extension/README.md");
  assert.match(content, /input\[type="file"\]/);
  assert.match(docs, /Attach selected document/);
  assert.match(content, /SECUREID_SMARTFILL_ATTACH_FILE/);\n  assert.match(content, /panel\\.append\\(result\\)/);
  assert.match(content, /new DataTransfer\(\)/);
  assert.match(content, /application\/pdf/);
});
