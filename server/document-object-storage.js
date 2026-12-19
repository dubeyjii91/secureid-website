import { createHash, createHmac } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");
const hmac = (key, value, encoding) => createHmac("sha256", key).update(value).digest(encoding);
const missingDocumentStorageError = () => Object.assign(
  new Error("Encrypted document storage object is unavailable."),
  { code: "DOCUMENT_STORAGE_NOT_FOUND" }
);

function storageConfig(env = process.env) {
  const enabled = String(env.DOCUMENT_OBJECT_STORAGE_ENABLED || "").toLowerCase() === "true";
  if (!enabled) return { enabled: false };
  const accessKeyId = String(env.DOCUMENT_OBJECT_STORAGE_ACCESS_KEY_ID || "").trim();
  const secretAccessKey = String(env.DOCUMENT_OBJECT_STORAGE_SECRET_ACCESS_KEY || "").trim();
  if (!accessKeyId || !secretAccessKey) {
    throw new Error("Encrypted object storage is enabled but its Railway access credentials are incomplete.");
  }
  return {
    enabled: true,
    endpoint: new URL("https://t3.storageapi.dev"),
    bucket: "secureid-documents-prod",
    region: "auto",
    accessKeyId,
    secretAccessKey,
    urlStyle: "virtual-host",
  };
}
function objectKeyFor(localPath) {
  const name = path.basename(String(localPath || ""));
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.json$/i.test(name)) {
    throw new Error("Encrypted document path does not contain a valid document UUID.");
  }
  return "documents/" + name.toLowerCase();
}

function signedRequest(config, method, key, body = Buffer.alloc(0)) {
  const endpoint = new URL(config.endpoint.toString());
  const encodedKey = key.split("/").map((part) => encodeURIComponent(part)).join("/");
  if (config.urlStyle === "virtual-host") endpoint.hostname = config.bucket + "." + endpoint.hostname;
  const prefix = endpoint.pathname.replace(/\/$/, "");
  endpoint.pathname = config.urlStyle === "path"
    ? prefix + "/" + encodeURIComponent(config.bucket) + "/" + encodedKey
    : prefix + "/" + encodedKey;
  endpoint.search = "";
  endpoint.hash = "";

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);
  const payloadHash = sha256(body);
  const host = endpoint.host.toLowerCase();
  const canonicalHeaders = "host:" + host + "\n" +
    "x-amz-content-sha256:" + payloadHash + "\n" +
    "x-amz-date:" + amzDate + "\n";
  const signedHeaders = "host;x-amz-content-sha256;x-amz-date";
  const canonicalRequest = [method, endpoint.pathname, "", canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = dateStamp + "/" + config.region + "/s3/aws4_request";
  const stringToSign = "AWS4-HMAC-SHA256\n" + amzDate + "\n" + scope + "\n" + sha256(canonicalRequest);
  const dateKey = hmac("AWS4" + config.secretAccessKey, dateStamp);
  const regionKey = hmac(dateKey, config.region);
  const serviceKey = hmac(regionKey, "s3");
  const signingKey = hmac(serviceKey, "aws4_request");
  const signature = hmac(signingKey, stringToSign, "hex");
  const authorization = "AWS4-HMAC-SHA256 Credential=" + config.accessKeyId + "/" + scope +
    ", SignedHeaders=" + signedHeaders + ", Signature=" + signature;
  return {
    url: endpoint,
    headers: {
      Authorization: authorization,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
    },
    body,
  };
}

async function objectRequest(config, method, key, body, fetchImpl) {
  const request = signedRequest(config, method, key, body);
  const response = await fetchImpl(request.url, {
    method,
    headers: request.headers,
    ...(method === "PUT" ? { body: request.body } : {}),
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
  });
  return response;
}

export function isDocumentObjectStorageEnabled(env = process.env) {
  return String(env.DOCUMENT_OBJECT_STORAGE_ENABLED || "").toLowerCase() === "true";
}

export async function mirrorEncryptedDocument(localPath, env = process.env, fetchImpl = fetch) {
  const config = storageConfig(env);
  if (!config.enabled) return { mirrored: false, reason: "disabled" };
  const key = objectKeyFor(localPath);
  const encrypted = readFileSync(localPath);
  const response = await objectRequest(config, "PUT", key, encrypted, fetchImpl);
  if (!response.ok) throw new Error("Encrypted object-storage upload failed with HTTP " + response.status + ".");
  return { mirrored: true, key, bytes: encrypted.length };
}

export async function writeEncryptedDocument(localPath, encryptedJson, env = process.env, fetchImpl = fetch) {
  mkdirSync(path.dirname(localPath), { recursive: true });
  writeFileSync(localPath, encryptedJson, { encoding: "utf8", mode: 0o600, flag: "wx" });
  try {
    await mirrorEncryptedDocument(localPath, env, fetchImpl);
  } catch (error) {
    rmSync(localPath, { force: true });
    throw error;
  }
}

export async function readEncryptedDocument(localPath, env = process.env, fetchImpl = fetch) {
  try { return readFileSync(localPath, "utf8"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const config = storageConfig(env);
  if (!config.enabled) throw missingDocumentStorageError();
  const key = objectKeyFor(localPath);
  const response = await objectRequest(config, "GET", key, Buffer.alloc(0), fetchImpl);
  if (response.status === 404) throw missingDocumentStorageError();
  if (!response.ok) throw new Error("Encrypted object-storage read failed with HTTP " + response.status + ".");
  const encrypted = Buffer.from(await response.arrayBuffer());
  if (!encrypted.length || encrypted.length > 12 * 1024 * 1024) throw new Error("Encrypted object-storage payload has an invalid size.");
  mkdirSync(path.dirname(localPath), { recursive: true });
  try { writeFileSync(localPath, encrypted, { mode: 0o600, flag: "wx" }); } catch (error) {
    if (error?.code !== "EEXIST") throw error;
  }
  return encrypted.toString("utf8");
}

export async function encryptedDocumentExists(localPath, env = process.env, fetchImpl = fetch) {
  try {
    const descriptor = openSync(localPath, "r");
    closeSync(descriptor);
    return true;
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  const config = storageConfig(env);
  if (!config.enabled) return false;
  const response = await objectRequest(config, "HEAD", objectKeyFor(localPath), Buffer.alloc(0), fetchImpl);
  if (response.status === 404) return false;
  if (!response.ok) throw new Error("Encrypted object-storage availability check failed with HTTP " + response.status + ".");
  return true;
}

export async function deleteEncryptedDocument(localPath, env = process.env, fetchImpl = fetch) {
  const config = storageConfig(env);
  if (config.enabled) {
    const response = await objectRequest(config, "DELETE", objectKeyFor(localPath), Buffer.alloc(0), fetchImpl);
    if (!response.ok && response.status !== 404) throw new Error("Encrypted object-storage delete failed with HTTP " + response.status + ".");
  }
  rmSync(localPath, { force: true });
  return true;
}

export function getDocumentObjectKey(localPath) {
  return objectKeyFor(localPath);
}
