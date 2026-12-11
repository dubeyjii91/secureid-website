import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { createCipheriv, createHmac, randomBytes, randomUUID } from "node:crypto";
import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import net from "node:net";

async function unusedPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const { port } = server.address();
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForEndpoint(url, child, getOutput) {
  const deadline = Date.now() + 30_000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) {
      throw new Error(`Isolated SecureID server exited early (${child.exitCode}): ${getOutput()}`);
    }
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return response;
      lastError = new Error(`Readiness returned HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(150);
  }
  throw new Error(`Isolated SecureID server did not become ready: ${lastError?.message || "timeout"}; ${getOutput()}`);
}

test("HTTP logout revokes browser and native tokens while leaving another session intact", { timeout: 45_000 }, async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "secureid-session-revocation-"));
  const databasePath = path.join(root, "secureid.sqlite");
  const storagePath = path.join(root, "documents");
  const backupPath = path.join(root, "backups");
  mkdirSync(storagePath, { recursive: true });
  mkdirSync(backupPath, { recursive: true });

  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  const appOrigin = "http://127.0.0.1:5173";
  const sessionSecret = randomBytes(32).toString("hex");
  const documentEncryptionKey = randomBytes(32);
  const child = spawn(process.execPath, ["server/server.js"], {
    cwd: path.resolve("."),
    env: {
      ...process.env,
      NODE_ENV: "test",
      PORT: String(port),
      APP_ORIGIN: appOrigin,
      DATABASE_PATH: databasePath,
      DOCUMENT_STORAGE_PATH: storagePath,
      BACKUP_DIR: backupPath,
      BACKUP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      DOCUMENT_ENCRYPTION_KEY: documentEncryptionKey.toString("base64"),
      SESSION_HASH_SECRET: sessionSecret,
      OTP_HASH_SECRET: randomBytes(32).toString("hex"),
      OTP_DELIVERY: "console",
      OWNER_EMAIL: "owner@example.test"
    },
    stdio: ["ignore", "pipe", "pipe"]
  });

  let output = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { output += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { output += chunk; });

  t.after(async () => {
    if (child.exitCode === null && !child.killed) child.kill("SIGTERM");
    await Promise.race([
      new Promise((resolve) => child.once("exit", resolve)),
      delay(3_000)
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
    rmSync(root, { recursive: true, force: true });
  });

  const csrfResponse = await waitForEndpoint(`${origin}/api/auth/csrf`, child, () => output);
  const csrfCookies = csrfResponse.headers.getSetCookie();
  const csrfCookie = csrfCookies.find((value) => value.startsWith("secureid.csrf="));
  assert.ok(csrfCookie, "CSRF bootstrap must issue the development CSRF cookie");
  const csrfToken = decodeURIComponent(csrfCookie.split(";")[0].slice("secureid.csrf=".length));

  const userId = randomUUID();
  const otherUserId = randomUUID();
  const browserToken = randomBytes(32).toString("base64url");
  const survivorToken = randomBytes(32).toString("base64url");
  const nativeToken = randomBytes(32).toString("base64url");
  const otherUserToken = randomBytes(32).toString("base64url");
  const ownDocumentId = randomUUID();
  const otherDocumentId = randomUUID();
  const ownProfile = { name: "Synthetic Owner", email: "owner.synthetic@example.test", studentId: "OWN-001" };
  const otherProfile = { name: "Synthetic Other", email: "other.synthetic@example.test", studentId: "OTHER-999" };
  const encryptProfile = (profile) => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", documentEncryptionKey, iv);
    const encrypted = Buffer.concat([cipher.update(Buffer.from(JSON.stringify(profile))), cipher.final()]);
    return JSON.stringify({ iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: encrypted.toString("base64") });
  };
  const hash = (token) => createHmac("sha256", sessionSecret).update(token).digest("hex");
  const now = Date.now();

  const db = new DatabaseSync(databasePath);
  try {
    const insertUser = db.prepare("INSERT INTO users (id,email,password_hash,role,created_at,otp_last_sent_at) VALUES (?,?,?,?,?,0)");
    insertUser.run(userId, "runtime-session@example.test", "unused-test-hash", "user", now);
    insertUser.run(otherUserId, "runtime-other@example.test", "unused-test-hash", "user", now);
    const insertSession = db.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at,mfa_verified_until,trusted_until,user_agent,ip_hash,last_seen_at) VALUES (?,?,?,?,?,0,?,?,?)");
    for (const token of [browserToken, survivorToken, nativeToken]) {
      insertSession.run(hash(token), userId, now + 60 * 60 * 1000, now, now + 30 * 60 * 1000, "runtime-test", null, now);
    }
    insertSession.run(hash(otherUserToken), otherUserId, now + 60 * 60 * 1000, now, now + 30 * 60 * 1000, "runtime-test", null, now);
    const insertProfile = db.prepare("INSERT INTO identity_profiles (user_id,encrypted_data,created_at,updated_at) VALUES (?,?,?,?)");
    insertProfile.run(userId, encryptProfile(ownProfile), now, now);
    insertProfile.run(otherUserId, encryptProfile(otherProfile), now, now);
    const insertDocument = db.prepare("INSERT INTO secure_documents (id,user_id,original_name,mime_type,size_bytes,encrypted_path,document_category,created_at,deleted_at) VALUES (?,?,?,?,?,?,?,?,NULL)");
    insertDocument.run(ownDocumentId, userId, "own-test-document.pdf", "application/pdf", 16, path.join(storagePath, "not-created-own.json"), "general", now);
    insertDocument.run(otherDocumentId, otherUserId, "other-test-document.pdf", "application/pdf", 18, path.join(storagePath, "not-created-other.json"), "general", now);
  } finally {
    db.close();
  }

  const browserCookie = `secureid.sid=${browserToken}; secureid.csrf=${csrfToken}`;
  const survivorCookie = `secureid.sid=${survivorToken}`;
  const otherUserCookie = `secureid.sid=${otherUserToken}`;
  const nativeHeaders = {
    "X-SecureID-Client": "native",
    Authorization: `Bearer ${nativeToken}`
  };

  const browserBefore = await fetch(`${origin}/api/auth/session`, { headers: { Cookie: browserCookie } });
  assert.equal(browserBefore.status, 200, "browser session should authenticate before logout");

  const logout = await fetch(`${origin}/api/auth/logout`, {
    method: "POST",
    headers: {
      Cookie: browserCookie,
      Origin: appOrigin,
      "Content-Type": "application/json",
      "X-CSRF-Token": csrfToken
    },
    body: "{}"
  });
  assert.equal(logout.status, 200, "browser logout should succeed");

  const browserReplay = await fetch(`${origin}/api/auth/session`, { headers: { Cookie: browserCookie } });
  assert.equal(browserReplay.status, 401, "replayed browser cookie must be rejected after logout");

  const survivor = await fetch(`${origin}/api/auth/session`, { headers: { Cookie: survivorCookie } });
  assert.equal(survivor.status, 200, "logging out one session must not revoke a different active session");

  const ownDocumentsResponse = await fetch(`${origin}/api/documents`, { headers: { Cookie: survivorCookie } });
  assert.equal(ownDocumentsResponse.status, 200, "authenticated owner should be able to list their documents");
  const ownDocuments = await ownDocumentsResponse.json();
  assert.deepEqual(ownDocuments.documents.map((document) => document.id), [ownDocumentId]);

  const otherUserDocumentsResponse = await fetch(`${origin}/api/documents`, { headers: { Cookie: otherUserCookie } });
  assert.equal(otherUserDocumentsResponse.status, 200, "second synthetic account should be able to list its own documents");
  const otherUserDocuments = await otherUserDocumentsResponse.json();
  assert.deepEqual(otherUserDocuments.documents.map((document) => document.id), [otherDocumentId]);

  const crossAccountDocumentRead = await fetch(`${origin}/api/documents/${ownDocumentId}`, { headers: { Cookie: otherUserCookie } });
  assert.equal(crossAccountDocumentRead.status, 404, "another account must not download a document it does not own");

  const ownIdentityResponse = await fetch(`${origin}/api/identity/profile`, { headers: { Cookie: survivorCookie } });
  assert.equal(ownIdentityResponse.status, 200, "account owner should be able to read their own identity profile");
  assert.match(ownIdentityResponse.headers.get("cache-control") || "", /no-store/i, "identity profile response must not be cached");
  const ownIdentity = await ownIdentityResponse.json();
  assert.deepEqual(ownIdentity.profile, ownProfile, "account owner should receive only their own identity profile");

  const otherIdentityResponse = await fetch(`${origin}/api/identity/profile`, { headers: { Cookie: otherUserCookie } });
  assert.equal(otherIdentityResponse.status, 200, "second account should be able to read its own identity profile");
  const otherIdentity = await otherIdentityResponse.json();
  assert.deepEqual(otherIdentity.profile, otherProfile, "second account should receive only its own identity profile");
  assert.notDeepEqual(otherIdentity.profile, ownIdentity.profile, "identity profiles must not leak across accounts");
  assert.equal(JSON.stringify(otherIdentity).includes(ownProfile.email), false, "second account response must not contain the first account's private email");

  const nativeBefore = await fetch(`${origin}/api/auth/session`, { headers: nativeHeaders });
  assert.equal(nativeBefore.status, 200, "native bearer session should authenticate before logout");

  const nativeLogout = await fetch(`${origin}/api/auth/logout`, {
    method: "POST",
    headers: { ...nativeHeaders, "Content-Type": "application/json" },
    body: "{}"
  });
  assert.equal(nativeLogout.status, 200, "native logout should succeed");

  const nativeReplay = await fetch(`${origin}/api/auth/session`, { headers: nativeHeaders });
  assert.equal(nativeReplay.status, 401, "replayed native bearer token must be rejected after logout");
});
