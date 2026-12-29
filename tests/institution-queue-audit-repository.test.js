import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createInstitutionQueueAuditRepository, createPostgresInstitutionQueueAuditRepository } from "../server/repositories/institution-queue-audit-repository.js";

test("SQLite queue audit repository lazily persists normalized events", () => {
  const database = new DatabaseSync(":memory:");
  try {
    const repository = createInstitutionQueueAuditRepository(database, { id: () => "audit-1" });
    database.exec(`CREATE TABLE institution_queue_audit(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL,actor_user_id TEXT NOT NULL,
      token_id TEXT,counter_id TEXT,action TEXT NOT NULL,details_json TEXT NOT NULL,created_at TEXT NOT NULL
    )`);
    const result = repository.append({
      institutionId: "college-1", actorUserId: "admin-1", action: "token_called",
      tokenId: "token-1", counterId: "counter-1", details: { tokenNumber: 7 }, createdAt: "2026-12-29T00:00:00.000Z"
    });
    assert.equal(result.changes, 1);
    const row = database.prepare("SELECT * FROM institution_queue_audit WHERE id='audit-1'").get();
    assert.deepEqual({ ...row }, {
      id: "audit-1", institution_id: "college-1", actor_user_id: "admin-1",
      token_id: "token-1", counter_id: "counter-1", action: "token_called",
      details_json: '{"tokenNumber":7}', created_at: "2026-12-29T00:00:00.000Z"
    });
    assert.throws(() => repository.append({ institutionId: "college-1" }), /require institution, actor, action and timestamp/);
  } finally { database.close(); }
});

test("PostgreSQL queue audit repository uses parameterized writes", async () => {
  const calls = [];
  const client = { query: async (...args) => { calls.push(args); return { rowCount: 1 }; } };
  const repository = createPostgresInstitutionQueueAuditRepository(client, { id: () => "audit-pg-1" });
  const result = await repository.append({
    institutionId: "college-1", actorUserId: "admin-1", action: "counter_created",
    details: { name: "Accounts" }, createdAt: "2026-12-29T00:00:00.000Z"
  });
  assert.equal(result.rowCount, 1);
  assert.match(calls[0][0], /VALUES\(\$1,\$2,\$3,\$4,\$5,\$6,\$7,\$8\)/);
  assert.deepEqual(calls[0][1], ["audit-pg-1", "college-1", "admin-1", null, null, "counter_created", '{"name":"Accounts"}', "2026-12-29T00:00:00.000Z"]);
});
