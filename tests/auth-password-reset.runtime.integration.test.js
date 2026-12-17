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

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function waitForEndpoint(url, child, output) {
  const deadline = Date.now() + 30_000;
  let lastError;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Isolated SecureID server exited early: ${output()}`);
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(1_000) });
      if (response.ok) return response;
      lastError = new Error(`Readiness returned HTTP ${response.status}`);
    } catch (error) { lastError = error; }
    await delay(150);
  }
  throw new Error(`Isolated SecureID server did not become ready: ${lastError?.message || "timeout"}; ${output()}`);
}

async function waitForResetToken(output, child, email) {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) throw new Error(`Isolated SecureID server exited early: ${output()}`);
    const relevant = output().split("\n").filter((line) => line.includes(email)).join("\n");
    const matches = [...relevant.matchAll(/reset_password=([A-Za-z0-9_-]{40,})/g)];
    if (matches.length) return matches.at(-1)[1];
    await delay(50);
  }
  throw new Error(`Password reset email was not emitted for the isolated account: ${email}`);
}

test("password recovery is non-enumerating, hashed, expiring, single-use, and updates credentials", { timeout: 60_000 }, async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "secureid-password-reset-"));
  const databasePath = path.join(root, "secureid.sqlite");
  const storagePath = path.join(root, "documents");
  const backupPath = path.join(root, "backups");
  mkdirSync(storagePath, { recursive: true });
  mkdirSync(backupPath, { recursive: true });

  const port = await unusedPort();
  const origin = `http://127.0.0.1:${port}`;
  const appOrigin = "http://127.0.0.1:5173";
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

  const email = "runtime-password-reset@example.test";
  const originalPassword = "Original-Runtime-Password-2026!";
  const registration = await fetch(`${origin}/api/auth/register`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ email, password: originalPassword })
  });
  assert.equal(registration.status, 201, await registration.clone().text());

  const unknownEmail = await fetch(`${origin}/api/auth/forgot-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ email: "unknown-password-reset@example.test" })
  });
  const unknownBody = await unknownEmail.json();
  assert.equal(unknownEmail.status, 200);
  assert.equal(unknownBody.success, true);

  const requestReset = async () => fetch(`${origin}/api/auth/forgot-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ email })
  });
  const resetRequest = await requestReset();
  assert.equal(resetRequest.status, 200, await resetRequest.clone().text());
  const resetBody = await resetRequest.json();
  assert.equal(resetBody.success, true);
  assert.equal(resetBody.message, unknownBody.message, "known and unknown accounts must receive the same recovery response");
  assert.equal(JSON.stringify(resetBody).includes("reset_password="), false, "reset token must never be returned by the API");

  const token = await waitForResetToken(() => output, child, email);
  const db = new DatabaseSync(databasePath);
  let userId;
  let originalHash;
  try {
    const user = db.prepare("SELECT id,password_hash FROM users WHERE email=? COLLATE NOCASE").get(email);
    assert.ok(user?.id);
    userId = user.id;
    originalHash = user.password_hash;
    const tokenRow = db.prepare("SELECT token_hash,expires_at,used_at FROM password_reset_tokens WHERE user_id=?").get(userId);
    assert.ok(tokenRow?.token_hash, "reset token hash must be persisted");
    assert.notEqual(tokenRow.token_hash, token, "plaintext reset token must not be stored");
    assert.ok(Number(tokenRow.expires_at) > Date.now());
    assert.equal(tokenRow.used_at, null);
  } finally {
    db.close();
  }

  const invalid = await fetch(`${origin}/api/auth/reset-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ token: "invalid-reset-token", password: "New-Runtime-Password-2026!" })
  });
  assert.equal(invalid.status, 400);

  const newPassword = "New-Runtime-Password-2026!";
  const reset = await fetch(`${origin}/api/auth/reset-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ token, password: newPassword })
  });
  assert.equal(reset.status, 200, await reset.clone().text());
  assert.equal((await reset.json()).success, true);

  const replay = await fetch(`${origin}/api/auth/reset-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ token, password: "Another-Runtime-Password-2026!" })
  });
  assert.equal(replay.status, 400, "a reset token must be single-use");

  const verifyDb = new DatabaseSync(databasePath);
  try {
    const updated = verifyDb.prepare("SELECT password_hash,password_changed_at FROM users WHERE id=?").get(userId);
    assert.notEqual(updated.password_hash, originalHash, "successful reset must replace the password hash");
    assert.ok(Number(updated.password_changed_at) > 0);
    assert.ok(verifyDb.prepare("SELECT used_at FROM password_reset_tokens WHERE user_id=?").get(userId).used_at);
  } finally {
    verifyDb.close();
  }

  const expiredRequest = await requestReset();
  assert.equal(expiredRequest.status, 200);
  const expiredToken = await waitForResetToken(() => output, child, email);
  const expireDb = new DatabaseSync(databasePath);
  try {
    expireDb.prepare("UPDATE password_reset_tokens SET expires_at=? WHERE user_id=?").run(Date.now() - 1, userId);
  } finally {
    expireDb.close();
  }
  const expired = await fetch(`${origin}/api/auth/reset-password`, {
    method: "POST",
    headers: requestHeaders,
    body: JSON.stringify({ token: expiredToken, password: "Expired-Runtime-Password-2026!" })
  });
  assert.equal(expired.status, 400, "expired reset links must be rejected");
});
