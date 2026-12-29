import crypto from "node:crypto";

const makeId=()=>crypto.randomUUID();

/** SQLite audit adapter. The caller owns the surrounding transaction. */
export function createInstitutionCertificateAuditRepository(database,{id=makeId}={}) {
 if(!database?.prepare)throw new TypeError("A SQLite-compatible database is required.");
 let insert;
 const statement=()=>insert??=database.prepare("INSERT INTO institution_certificate_audit(id,institution_id,actor_user_id,action,entity_id,details_json,created_at) VALUES(?,?,?,?,?,?,?)");
 return Object.freeze({append(event){
  if(!event?.institutionId||!event?.actorUserId||!event?.action||!event?.createdAt)throw new TypeError("Certificate audit events require institution, actor, action and timestamp fields.");
  return statement().run(id(),event.institutionId,event.actorUserId,event.action,event.entityId,JSON.stringify(event.details??{}),event.createdAt);
 }});
}
