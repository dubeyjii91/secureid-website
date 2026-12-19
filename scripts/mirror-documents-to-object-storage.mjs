import { DatabaseSync } from "node:sqlite";
import path from "node:path";
import { resolveDocumentStorageDirectory } from "../server/backup-manager.js";
import { isDocumentObjectStorageEnabled, mirrorEncryptedDocument } from "../server/document-object-storage.js";

if (!isDocumentObjectStorageEnabled()) {
  throw new Error("Set DOCUMENT_OBJECT_STORAGE_ENABLED=true and configure the S3-compatible credentials before running this migration.");
}
const databasePath = path.resolve(process.env.DATABASE_PATH || "./data/secureid.sqlite");
const documentRoot = path.resolve(resolveDocumentStorageDirectory(process.env));
const database = new DatabaseSync(databasePath, { readOnly: true, timeout: 5000 });
let copied = 0;
let alreadyMirroredOrRecovered = 0;
let failed = 0;
try {
  const rows = database.prepare("SELECT id,encrypted_path FROM secure_documents WHERE deleted_at IS NULL ORDER BY id").all();
  for (const row of rows) {
    const rawPath = String(row.encrypted_path || "");
    const candidate = path.resolve(rawPath);
    const relative = path.relative(documentRoot, candidate);
    if (!rawPath || relative === "" || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) {
      failed += 1;
      process.stderr.write("Skipped a document with an invalid storage path.\n");
      continue;
    }
    try {
      const result = await mirrorEncryptedDocument(candidate);
      if (result.mirrored) copied += 1;
      else alreadyMirroredOrRecovered += 1;
    } catch {
      failed += 1;
      process.stderr.write("A document could not be mirrored; no database rows were changed.\n");
    }
  }
  process.stdout.write(JSON.stringify({
    success: failed === 0,
    scanned: rows.length,
    mirrored: copied,
    recoveredFromObjectStorage: alreadyMirroredOrRecovered,
    failed,
    databaseChanged: false,
    localEncryptedFilesRetained: true,
  }) + "\n");
  if (failed) process.exitCode = 1;
} finally {
  database.close();
}
