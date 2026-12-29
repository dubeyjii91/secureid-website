import crypto from "node:crypto";

const makeId = () => crypto.randomUUID();

/**
 * Persistence boundary for institution service-queue audit events.
 * The synchronous adapter deliberately prepares its statement lazily because
 * route registration can precede feature-table creation in isolated runtimes.
 */
export function createInstitutionQueueAuditRepository(database, { id = makeId } = {}) {
  if (!database?.prepare) throw new TypeError("A SQLite-compatible database is required.");
  let insert;
  const statement = () => insert ??= database.prepare(
    "INSERT INTO institution_queue_audit(id,institution_id,actor_user_id,token_id,counter_id,action,details_json,created_at) VALUES(?,?,?,?,?,?,?,?)"
  );
  return Object.freeze({
    append(event) {
      if (!event?.institutionId || !event?.actorUserId || !event?.action || !event?.createdAt) {
        throw new TypeError("Queue audit events require institution, actor, action and timestamp fields.");
      }
      return statement().run(
        id(), event.institutionId, event.actorUserId, event.tokenId ?? null,
        event.counterId ?? null, event.action, JSON.stringify(event.details ?? {}), event.createdAt
      );
    }
  });
}

/** Async PostgreSQL adapter accepts a transaction-scoped client. */
export function createPostgresInstitutionQueueAuditRepository(client, { id = makeId } = {}) {
  if (!client?.query) throw new TypeError("A PostgreSQL-compatible client is required.");
  return Object.freeze({
    async append(event) {
      if (!event?.institutionId || !event?.actorUserId || !event?.action || !event?.createdAt) {
        throw new TypeError("Queue audit events require institution, actor, action and timestamp fields.");
      }
      return client.query(
        "INSERT INTO institution_queue_audit(id,institution_id,actor_user_id,token_id,counter_id,action,details_json,created_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)",
        [id(), event.institutionId, event.actorUserId, event.tokenId ?? null,
          event.counterId ?? null, event.action, JSON.stringify(event.details ?? {}), event.createdAt]
      );
    }
  });
}
