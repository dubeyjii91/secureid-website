import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const server = await readFile(new URL("../server/server.js", import.meta.url), "utf8");
const storage = await readFile(new URL("../server/document-object-storage.js", import.meta.url), "utf8");

test("account deletion delegates document paths to a basename-confined storage helper", () => {
  assert.ok(server.includes('await deleteEncryptedDocument(String(doc.encrypted_path||""));'));
  assert.ok(storage.includes('const name = path.basename(String(localPath || ""));'));
  assert.ok(storage.includes('return path.join(root, name);'));
  assert.ok(storage.includes('throw new Error("Encrypted document filename is invalid.");'));
});
