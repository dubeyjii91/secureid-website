import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../server/server.js", import.meta.url), "utf8");
const sessionRepository = await readFile(new URL("../server/repositories/session-repository.js", import.meta.url), "utf8");

test("session lifetime has both absolute and idle expiry boundaries", () => {
  assert.match(server, /const sessionTtlMs = 8 \* 60 \* 60 \* 1000/);
  assert.match(server, /const sessionIdleTtlMs = 2 \* 60 \* 60 \* 1000/);
  assert.match(server, /Number\(row\.expires_at\) <= Date\.now\(\)/);
  assert.match(server, /Date\.now\(\) - Number\(row\.last_seen_at\) > sessionIdleTtlMs/);
  assert.match(server, /await sessionRepository\.deleteByTokenHash\(tokenHash\)/);
  assert.match(server, /clearSessionCookie\(res\)/);
});

test("production authentication cookies remain host-only, secure, HttpOnly and SameSite strict", () => {
  assert.match(server, /const sessionCookieName = isProduction \? "__Host-secureid\.sid"/);
  assert.match(server, /const csrfCookieName = isProduction \? "__Host-secureid\.csrf"/);
  assert.match(server, /"HttpOnly", "SameSite=Strict"/);
  assert.match(server, /if \(isProduction\) parts\.push\("Secure"\)/);
  assert.match(server, /"Path=\/", `Max-Age=\$\{Math\.floor\(maxAgeMs \/ 1000\)\}`, "HttpOnly", "SameSite=Strict"/);
});

test("state-changing requests require matching CSRF cookie and header and production origin", () => {
  assert.match(server, /if \(isProduction && req\.get\("origin"\) !== appOrigin && !nativeBootstrap && !nativeBearer\)/);
  assert.match(server, /const nativeBootstrap = nativeClient && !req\.get\("origin"\)/);
  assert.match(server, /const nativeBearer = Boolean\(bearerToken && database\.prepare/);
  assert.match(server, /req\.get\("X-SecureID-Client"\) === "native"/);
  assert.match(server, /const cookieToken=getCookie\(req,csrfCookieName\)/);
  assert.match(server, /const headerToken=String\(req\.get\("X-CSRF-Token"\) \|\| ""\)/);
  assert.match(server, /cookieToken !== headerToken/);
  assert.match(server, /CSRF_VALIDATION_FAILED/);
});

test("production refuses console-only OTP delivery and non-HTTPS origins", () => {
  assert.match(server, /if \(isProduction && !\["resend", "smtp", "brevo"\]\.includes\(otpDelivery\)\)/);
  assert.match(server, /if \(isProduction && !appOrigin\.startsWith\("https:\/\/"\)\)/);
});

test("native sessions use a server-issued bearer token and keep browser cookie auth intact", () => {
  assert.match(server, /const nativeSessionToken = await createSession\(row\.id, req, res\)/);
  assert.match(server, /req\.get\("X-SecureID-Client"\) === "native" \? \{ nativeSessionToken \} : \{\}/);
  assert.match(server, /const nativeToken = req\.get\("X-SecureID-Client"\) === "native"/);
  assert.match(server, /authorization\.slice\(7\)/);
  assert.match(server, /csrfToken \} : \{\}/);
  assert.match(server, /nativeBearer = Boolean\(bearerToken && database\.prepare/);
});

test("logout revokes the exact server-side session so a replayed token cannot authenticate", () => {
  const logoutRoute = server.match(/app\.post\("\/api\/auth\/logout"[\s\S]*?\n\}\);/);
  assert.ok(logoutRoute, "logout route must remain registered");
  assert.match(logoutRoute[0], /await sessionRepository\.deleteByTokenHash\(req\.session\.token_hash\)/);
  assert.match(logoutRoute[0], /req\.session\.token_hash/);
  assert.match(logoutRoute[0], /clearSessionCookie\(res\)/);
  assert.match(logoutRoute[0], /res\.json\(\{ success: true \}\)/);
  assert.match(sessionRepository, /SELECT s\.token_hash, s\.expires_at[\s\S]*?WHERE s\.token_hash = \?/);
});
