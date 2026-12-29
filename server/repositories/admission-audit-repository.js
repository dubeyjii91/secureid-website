import crypto from "node:crypto";

const makeId = () => crypto.randomUUID();

/**
 * Admission audit persistence boundary. The SQLite adapter is used by the
 * current synchronous request handlers; the PostgreSQL adapter is async and
 * accepts a transaction-scoped pg client so callers can keep state + audit
 * writes in one transaction when the admission flow is migrated.
 */
export function createAdmissionAuditRepository(database, { id = makeId } = {}) {
  if (!database?.prepare) throw new TypeError("A SQLite-compatible database is required.");
  // Prepare lazily: registration may run before the feature creates its tables,
  // and unrelated feature tests can register routes against minimal databases.
  let insert;
  const getInsert = () => insert ??= database.prepare(
    "INSERT INTO institution_admission_audit(id,request_id,institution_id,actor_user_id,action,from_status,to_status,note,created_at) VALUES(?,?,?,?,?,?,?,?,?)"
  );
  return Object.freeze({
    append(event) {
      if (!event?.requestId || !event?.institutionId || !event?.actorUserId || !event?.action || !event?.createdAt) {
        throw new TypeError("Admission audit events require request, institution, actor, action and timestamp fields.");
      }
      return getInsert().run(id(), event.requestId, event.institutionId, event.actorUserId,
        event.action, event.fromStatus ?? null, event.toStatus ?? null,
        event.note ?? null, event.createdAt);
    }
  });
}

export function createPostgresAdmissionAuditRepository(client, { id = makeId } = {}) {
  if (!client?.query) throw new TypeError("A PostgreSQL-compatible client is required.");
  return Object.freeze({
    async append(event) {
      if (!event?.requestId || !event?.institutionId || !event?.actorUserId || !event?.action || !event?.createdAt) {
        throw new TypeError("Admission audit events require request, institution, actor, action and timestamp fields.");
      }
      return client.query(
        "INSERT INTO institution_admission_audit(id,request_id,institution_id,actor_user_id,action,from_status,to_status,note,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)",
        [id(), event.requestId, event.institutionId, event.actorUserId, event.action,
          event.fromStatus ?? null, event.toStatus ?? null, event.note ?? null, event.createdAt]
      );
    }
  });
}
