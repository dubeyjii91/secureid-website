import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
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
  const browserToken = randomBytes(32).toString("base64url");
  const survivorToken = randomBytes(32).toString("base64url");
  const nativeToken = randomBytes(32).toString("base64url");
  const hash = (token) => createHmac("sha256", sessionSecret).update(token).digest("hex");
  const now = Date.now();

  const db = new DatabaseSync(databasePath);
  try {
    db.prepare("INSERT INTO users (id,email,password_hash,role,created_at,otp_last_sent_at) VALUES (?,?,?,?,?,0)")
      .run(userId, "runtime-session@example.test", "unused-test-hash", "user", now);
    const insertSession = db.prepare("INSERT INTO sessions (token_hash,user_id,expires_at,created_at,mfa_verified_until,trusted_until,user_agent,ip_hash,last_seen_at) VALUES (?,?,?, ?,0,0,?,?,?)");
    for (const token of [browserToken, survivorToken, nativeToken]) {
      insertSession.run(hash(token), userId, now + 60 * 60 * 1000, now, "runtime-test", null, now);
    }
  } finally {
    db.close();
  }

  const browserCookie = `secureid.sid=${browserToken}; secureid.csrf=${csrfToken}`;
  const survivorCookie = `secureid.sid=${survivorToken}`;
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
