import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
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
    if (child.exitCode !== null) throw new Error(`Isolated SecureID server exited early (${child.exitCode}): ${getOutput()}`);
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

async function waitForVerificationToken(getOutput, child) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Isolated SecureID server exited early: ${getOutput()}`);
    const match = getOutput().match(/verify_email=([A-Za-z0-9_-]{40,})/);
    if (match) return decodeURIComponent(match[1]);
    await delay(50);
  }
  throw new Error(`Verification email was not emitted to the isolated console transport: ${getOutput()}`);
}

test("registration issues a hashed single-use email verification token and enforces expiry", { timeout: 60_000 }, async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "secureid-auth-registration-"));
  const databasePath = path.join(root, "secureid.sqlite");
  const storagePath = path.join(root, "documents");
  const backupPath = path.join(root, "backups");
  mkdirSync(storagePath, { recursive: true });
  mkdirSync(backupPath, { recursive: true });

  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  const appOrigin = "http://127.0.0.1:5173";
  const otpSecret = randomBytes(32).toString("hex");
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
      DOCUMENT_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
      SESSION_HASH_SECRET: randomBytes(32).toString("hex"),
      OTP_HASH_SECRET: otpSecret,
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
    await Promise.race([new Promise((resolve) => child.once("exit", resolve)), delay(3_000)]);
    if (child.exitCode === null) child.kill("SIGKILL");
    rmSync(root, { recursive: true, force: true });
  });

  const csrfResponse = await waitForEndpoint(`${origin}/api/auth/csrf`, child, () => output);
  const csrfCookie = csrfResponse.headers.getSetCookie().find((value) => value.startsWith("secureid.csrf="));
  assert.ok(csrfCookie, "CSRF bootstrap must issue the development CSRF cookie");
  const csrfToken = decodeURIComponent(csrfCookie.split(";")[0].slice("secureid.csrf=".length));
  const requestHeaders = {
    Origin: appOrigin,
    Cookie: `secureid.csrf=${csrfToken}`,
    "X-CSRF-Token": csrfToken,
    "Content-Type": "application/json"
  };

  const email = "runtime-registration@example.test";
  const password = "Runtime-Test-Password-2026!";
  const registration = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ email, password })
  });
  await delay(100);
  assert.equal(registration.status, 201, (await registration.clone().text()) + "\nServer output:\n" + output);
  const registrationBody = await registration.json();
  assert.equal(registrationBody.success, true);
  assert.equal(registrationBody.emailVerificationRequired, true);
  assert.equal(registrationBody.user.email, email);
  assert.equal(registrationBody.user.mfaVerified, false);
  assert.equal(JSON.stringify(registrationBody).includes("verify_email="), false, "verification token must never be returned by registration API");

  const token = await waitForVerificationToken(() => output, child);
  assert.match(token, /^[A-Za-z0-9_-]{40,}$/);

  const db = new DatabaseSync(databasePath);
  try {
    const user = db.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE").get(email);
    assert.ok(user?.id, "registration must persist the account");
    const verificationState = db.prepare("SELECT verified_at FROM email_verification_state WHERE user_id=?").get(user.id);
    assert.equal(verificationState?.verified_at, null, "new account must remain unverified before link use");
    const tokenRow = db.prepare("SELECT token_hash,expires_at,used_at FROM email_verification_tokens WHERE user_id=?").get(user.id);
    assert.ok(tokenRow?.token_hash, "registration must persist a verification token hash");
    assert.notEqual(tokenRow.token_hash, token, "plaintext verification token must not be stored");
    assert.equal(tokenRow.used_at, null);
    assert.ok(Number(tokenRow.expires_at) > Date.now());

    const duplicate = await fetch(`${origin}/api/auth/register`, {
      method: "POST",
      headers: requestHeaders,
      body: JSON.stringify({ email, password })
    });
    assert.equal(duplicate.status, 409, "duplicate email must not create a second account");
    assert.equal(db.prepare("SELECT COUNT(*) AS count FROM users WHERE email=? COLLATE NOCASE").get(email).count, 1);
  } finally {
    db.close();
  }

  const invalid = await fetch(`${origin}/api/auth/verify-email?token=invalid-token-value`);
  assert.equal(invalid.status, 400);

  const verified = await fetch(`${origin}/api/auth/verify-email?token=${encodeURIComponent(token)}`);
  assert.equal(verified.status, 200, await verified.clone().text());
  const verifiedBody = await verified.json();
  assert.equal(verifiedBody.success, true);
  assert.equal(verifiedBody.emailVerified, true);

  const replay = await fetch(`${origin}/api/auth/verify-email?token=${encodeURIComponent(token)}`);
  assert.equal(replay.status, 400, "verification links must be single-use");

  const expiredEmail = "runtime-expired-verification@example.test";
  const expiredRegistration = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ email: expiredEmail, password })
  });
  assert.equal(expiredRegistration.status, 201, await expiredRegistration.clone().text());
  const expiredToken = await waitForVerificationToken(
    () => output.slice(output.indexOf('"to":"runtime-expired-verification@example.test"')),
    child
  );

  const expiredDb = new DatabaseSync(databasePath);
  try {
    const expiredUser = expiredDb.prepare("SELECT id FROM users WHERE email=? COLLATE NOCASE").get(expiredEmail);
    assert.ok(expiredUser?.id);
    expiredDb.prepare("UPDATE email_verification_tokens SET expires_at=? WHERE user_id=?").run(Date.now() - 1, expiredUser.id);
  } finally {
    expiredDb.close();
  }
  const expired = await fetch(`${origin}/api/auth/verify-email?token=${encodeURIComponent(expiredToken)}`);
  assert.equal(expired.status, 400, "expired verification links must be rejected");
});
