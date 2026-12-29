import crypto from "node:crypto";
const makeId=()=>crypto.randomUUID();

/** SQLite audit persistence adapter; statement preparation is deferred until first write. */
export function createInstitutionLibraryAuditRepository(database,{id=makeId}={}) {
  if(!database?.prepare)throw new TypeError("A SQLite-compatible database is required.");
  let insert;
  const statement=()=>insert??=database.prepare("INSERT INTO institution_library_audit(id,institution_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)");
  return Object.freeze({
    append(event) {
      if(!event?.institutionId||!event?.actorUserId||!event?.action||!event?.createdAt)
        throw new TypeError("Library audit events require institution, actor, action and timestamp fields.");
      return statement().run(id(),event.institutionId,event.actorUserId,event.action,event.entityId??null,JSON.stringify(event.details??{}),event.createdAt);
    }
  });
}

/** Async PostgreSQL adapter accepts a transaction-scoped client. */
export function createPostgresInstitutionLibraryAuditRepository(client,{id=makeId}={}) {
  if(!client?.query)throw new TypeError("A PostgreSQL-compatible client is required.");
  return Object.freeze({
    async append(event) {
      if(!event?.institutionId||!event?.actorUserId||!event?.action||!event?.createdAt)
        throw new TypeError("Library audit events require institution, actor, action and timestamp fields.");
      return client.query(
        "INSERT INTO institution_library_audit(id,institution_id,actor_user_id,action,entity_id,details_json,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id(),event.institutionId,event.actorUserId,event.action,event.entityId??null,JSON.stringify(event.details??{}),event.createdAt]
      );
    }
  });
}
