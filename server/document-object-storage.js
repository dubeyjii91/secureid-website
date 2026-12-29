import { createHash, createHmac } from "node:crypto";
import { constants as fsConstants, closeSync, ftruncateSync, mkdirSync, openSync, readFileSync, rmSync, writeSync } from "node:fs";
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
  const endpointValue = String(env.DOCUMENT_OBJECT_STORAGE_ENDPOINT || "").trim();
  const bucket = String(env.DOCUMENT_OBJECT_STORAGE_BUCKET || "").trim();
  const region = String(env.DOCUMENT_OBJECT_STORAGE_REGION || "").trim();
  const urlStyle = String(env.DOCUMENT_OBJECT_STORAGE_URL_STYLE || "").trim().toLowerCase();
  if (!endpointValue || !bucket || !region || !["path", "virtual-host"].includes(urlStyle)) {
    throw new Error("Encrypted object storage is enabled but its Railway bucket connection settings are incomplete.");
  }
  let endpoint;
  try { endpoint = new URL(endpointValue); }
  catch { throw new Error("Encrypted object storage endpoint is invalid."); }
  if (endpoint.protocol !== "https:" || endpoint.username || endpoint.password || endpoint.search || endpoint.hash) {
    throw new Error("Encrypted object storage endpoint must be a clean HTTPS URL.");
  }
  return { enabled: true, endpoint, bucket, region, accessKeyId, secretAccessKey, urlStyle };
}
function assertLocalDocumentPath(localPath, env = process.env) {
  const explicit = String(env.DOCUMENT_STORAGE_PATH || "").trim();
  const volume = String(env.RAILWAY_VOLUME_MOUNT_PATH || "").trim();
  const root = path.resolve(explicit || (volume
    ? path.join(volume, "secureid-documents")
    : env.NODE_ENV === "production" ? "/data/secureid-documents" : "./data/secureid-documents"));
  const name = path.basename(String(localPath || ""));
  if (!/^[A-Za-z0-9._-]{1,120}\.json$/.test(name) || name === "." || name === "..") {
    throw new Error("Encrypted document filename is invalid.");
  }
  // Resolve only the validated filename under the configured root; never use
  // a directory supplied by a database row or request.
  return path.join(root, name);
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
  const safePath = assertLocalDocumentPath(localPath, env);
  const key = objectKeyFor(safePath);
  let encrypted;
  try { encrypted = readFileSync(safePath); }
  catch (error) {
    if (error?.code !== "ENOENT") throw error;
    await readEncryptedDocument(localPath, env, fetchImpl);
    return { mirrored: false, reason: "already-in-object-storage", key };
  }
  const response = await objectRequest(config, "PUT", key, encrypted, fetchImpl);
  if (!response.ok) throw new Error("Encrypted object-storage upload failed with HTTP " + response.status + ".");
  return { mirrored: true, key, bytes: encrypted.length };
}

export async function writeEncryptedDocument(localPath, encryptedJson, env = process.env, fetchImpl = fetch) {
  const safePath = assertLocalDocumentPath(localPath, env);
  const config = storageConfig(env);
  const key = config.enabled ? objectKeyFor(safePath) : null;
  const bytes = Buffer.from(String(encryptedJson), "utf8");
  if (config.enabled) {
    const response = await objectRequest(config, "PUT", key, bytes, fetchImpl);
    if (!response.ok) throw new Error("Encrypted object-storage upload failed with HTTP " + response.status + ".");
  }

  const finalPath = assertLocalDocumentPath(localPath, env);
  mkdirSync(path.dirname(finalPath), { recursive: true });
  const flags = fsConstants.O_WRONLY | fsConstants.O_CREAT | fsConstants.O_EXCL | (fsConstants.O_NOFOLLOW || 0);
  let descriptor;
  try {
    descriptor = openSync(finalPath, flags, 0o600);
    let offset = 0;
    while (offset < bytes.length) {
      const written = writeSync(descriptor, bytes, offset, bytes.length - offset);
      if (written <= 0) throw new Error("Encrypted document write did not complete.");
      offset += written;
    }
    closeSync(descriptor);
    descriptor = undefined;
  } catch (error) {
    if (descriptor !== undefined) {
      try { ftruncateSync(descriptor, 0); } catch {}
      try { closeSync(descriptor); } catch {}
    }
    if (config.enabled) {
      try { await objectRequest(config, "DELETE", key, Buffer.alloc(0), fetchImpl); } catch {}
    }
    throw error;
  }
}
export async function readEncryptedDocument(localPath, env = process.env, fetchImpl = fetch) {
  const safePath = assertLocalDocumentPath(localPath, env);
  try { return readFileSync(safePath, "utf8"); }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  const config = storageConfig(env);
  if (!config.enabled) throw missingDocumentStorageError();
  const key = objectKeyFor(safePath);
  const response = await objectRequest(config, "GET", key, Buffer.alloc(0), fetchImpl);
  if (response.status === 404) throw missingDocumentStorageError();
  if (!response.ok) throw new Error("Encrypted object-storage read failed with HTTP " + response.status + ".");
  const encrypted = Buffer.from(await response.arrayBuffer());
  if (!encrypted.length || encrypted.length > 12 * 1024 * 1024) throw new Error("Encrypted object-storage payload has an invalid size.");
  return encrypted.toString("utf8");
}
export async function deleteEncryptedDocument(localPath, env = process.env, fetchImpl = fetch) {
  const safePath = assertLocalDocumentPath(localPath, env);
  const config = storageConfig(env);
  let objectDeleted = false;

  // Delete the remote copy first. If the request fails, keep the local
  // encrypted copy intact so the caller can safely retry instead of leaving
  // an orphaned object that is no longer discoverable from the database.
  if (config.enabled) {
    const response = await objectRequest(config, "DELETE", objectKeyFor(safePath), Buffer.alloc(0), fetchImpl);
    if (!response.ok && response.status !== 404) {
      throw new Error("Encrypted object-storage delete failed with HTTP " + response.status + ".");
    }
    objectDeleted = response.status !== 404;
  }

  let localDeleted = false;
  try { rmSync(safePath); localDeleted = true; }
  catch (error) { if (error?.code !== "ENOENT") throw error; }
  return objectDeleted || localDeleted;
}

