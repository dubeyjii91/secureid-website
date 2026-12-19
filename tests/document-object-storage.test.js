import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  deleteEncryptedDocument,
  encryptedDocumentExists,
  readEncryptedDocument,
  writeEncryptedDocument,
} from "../server/document-object-storage.js";

const documentId = "8a1f3a3b-4b21-4c2a-9e31-0e4c2d9e7f10";
const payload = JSON.stringify({ version: 1, iv: "synthetic", data: "encrypted-only", tag: "tag" });

function fixture(t) {
  const objects = new Map();
  const requests = [];
  const fetchImpl = async (url, init) => {
    const parsed = new URL(url);
    assert.equal(parsed.hostname, "secureid-documents-prod.t3.storageapi.dev", "requests stay pinned to the provisioned Railway bucket");
    assert.ok(init.headers.Authorization.startsWith("AWS4-HMAC-SHA256 "));
    requests.push({ method: init.method, key: parsed.pathname });
    const key = parsed.pathname.startsWith("/documents/") ? parsed.pathname.slice("/documents/".length) : parsed.pathname;
    if (init.method === "PUT") {
      objects.set(key, Buffer.from(init.body));
      return new Response(null, { status: 200 });
    }
    if (init.method === "GET") {
      if (!objects.has(key)) return new Response(null, { status: 404 });
      return new Response(objects.get(key), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (init.method === "HEAD") return new Response(null, { status: objects.has(key) ? 200 : 404 });
    if (init.method === "DELETE") {
      objects.delete(key);
      return new Response(null, { status: 204 });
    }
    return new Response(null, { status: 405 });
  };
  const root = mkdtempSync(path.join(tmpdir(), "secureid-object-store-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const env = {
    NODE_ENV: "test",
    DOCUMENT_OBJECT_STORAGE_ENABLED: "true",
    DOCUMENT_OBJECT_STORAGE_ACCESS_KEY_ID: "test-access-key",
    DOCUMENT_OBJECT_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
  };
  return { env, objects, requests, localPath: path.join(root, documentId + ".json"), fetchImpl };
}

test("encrypted documents are mirrored, recovered from object storage, and deleted from both copies", async (t) => {
  const { env, objects, requests, localPath, fetchImpl } = fixture(t);
  await writeEncryptedDocument(localPath, payload, env, fetchImpl);
  assert.equal(readFileSync(localPath, "utf8"), payload);
  assert.equal(objects.size, 1);
  assert.equal(objects.get(documentId + ".json").toString("utf8"), payload);

  unlinkSync(localPath);
  assert.equal(await encryptedDocumentExists(localPath, env, fetchImpl), true);
  assert.equal(await readEncryptedDocument(localPath, env, fetchImpl), payload);
  assert.equal(readFileSync(localPath, "utf8"), payload, "recovered encrypted bytes are cached locally");

  await deleteEncryptedDocument(localPath, env, fetchImpl);
  assert.equal(objects.size, 0);
  assert.equal(await encryptedDocumentExists(localPath, env, fetchImpl), false);
  assert.deepEqual(requests.map(item => item.method), ["PUT", "HEAD", "GET", "DELETE", "HEAD"]);
});

test("object storage remains opt-in and local-only mode preserves existing behavior", async (t) => {
  const { env, objects, localPath, fetchImpl } = fixture(t);
  env.DOCUMENT_OBJECT_STORAGE_ENABLED = "false";
  await writeEncryptedDocument(localPath, payload, env, fetchImpl);
  assert.equal(readFileSync(localPath, "utf8"), payload);
  assert.equal(objects.size, 0);
  await deleteEncryptedDocument(localPath, env, fetchImpl);
  assert.equal(objects.size, 0);
});

test("enabled object storage fails closed when connection credentials are incomplete", async (t) => {
  const { env, localPath, fetchImpl } = fixture(t);
  delete env.DOCUMENT_OBJECT_STORAGE_SECRET_ACCESS_KEY;
  await assert.rejects(
    writeEncryptedDocument(localPath, payload, env, fetchImpl),
    /access credentials are incomplete/
  );
});
