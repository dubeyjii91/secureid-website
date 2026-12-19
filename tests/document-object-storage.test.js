import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, unlinkSync } from "node:fs";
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

async function fixture(t) {
  const objects = new Map();
  const server = createServer(async (req, res) => {
    if (!req.headers.authorization?.startsWith("AWS4-HMAC-SHA256 ")) {
      res.writeHead(401).end();
      return;
    }
    const key = req.url.replace(/^\/secureid-documents\//, "");
    if (req.method === "PUT") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      objects.set(key, Buffer.concat(chunks));
      res.writeHead(200).end();
      return;
    }
    if (req.method === "GET") {
      if (!objects.has(key)) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "application/json" }).end(objects.get(key));
      return;
    }
    if (req.method === "HEAD") return res.writeHead(objects.has(key) ? 200 : 404).end();
    if (req.method === "DELETE") {
      objects.delete(key);
      return res.writeHead(204).end();
    }
    res.writeHead(405).end();
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const root = mkdtempSync(path.join(tmpdir(), "secureid-object-store-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const address = server.address();
  const env = {
    NODE_ENV: "test",
    DOCUMENT_OBJECT_STORAGE_ENABLED: "true",
    DOCUMENT_OBJECT_STORAGE_ENDPOINT: "http://127.0.0.1:" + address.port,
    DOCUMENT_OBJECT_STORAGE_BUCKET: "secureid-documents",
    DOCUMENT_OBJECT_STORAGE_REGION: "auto",
    DOCUMENT_OBJECT_STORAGE_ACCESS_KEY_ID: "test-access-key",
    DOCUMENT_OBJECT_STORAGE_SECRET_ACCESS_KEY: "test-secret-key",
    DOCUMENT_OBJECT_STORAGE_URL_STYLE: "path",
  };
  return { env, objects, localPath: path.join(root, documentId + ".json") };
}

test("encrypted documents are mirrored, recovered from object storage, and deleted from both copies", async (t) => {
  const { env, objects, localPath } = await fixture(t);
  await writeEncryptedDocument(localPath, payload, env);
  assert.equal(readFileSync(localPath, "utf8"), payload);
  assert.equal(objects.size, 1);
  assert.equal(objects.get("documents/" + documentId + ".json").toString("utf8"), payload);

  unlinkSync(localPath);
  assert.equal(await encryptedDocumentExists(localPath, env), true);
  assert.equal(await readEncryptedDocument(localPath, env), payload);
  assert.equal(readFileSync(localPath, "utf8"), payload, "recovered encrypted bytes are cached with local file permissions");

  await deleteEncryptedDocument(localPath, env);
  assert.equal(objects.size, 0);
  assert.equal(await encryptedDocumentExists(localPath, env), false);
});

test("object storage remains opt-in and local-only mode preserves existing behavior", async (t) => {
  const { env, objects, localPath } = await fixture(t);
  env.DOCUMENT_OBJECT_STORAGE_ENABLED = "false";
  await writeEncryptedDocument(localPath, payload, env);
  assert.equal(readFileSync(localPath, "utf8"), payload);
  assert.equal(objects.size, 0);
  await deleteEncryptedDocument(localPath, env);
  assert.equal(objects.size, 0);
});

test("enabled object storage fails closed when connection credentials are incomplete", async (t) => {
  const { env, localPath } = await fixture(t);
  delete env.DOCUMENT_OBJECT_STORAGE_SECRET_ACCESS_KEY;
  await assert.rejects(
    writeEncryptedDocument(localPath, payload, env),
    /connection variables are incomplete/
  );
});
