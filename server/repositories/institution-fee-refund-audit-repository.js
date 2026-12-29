import crypto from "node:crypto";

const makeId=()=>crypto.randomUUID();
const validate=event=>{
  if(!event?.institutionId||!event?.refundId||!event?.actorUserId||!event?.action||!event?.createdAt)
    throw new TypeError("Fee refund audit events require institution, refund, actor, action and timestamp fields.");
  return event;
};

/** SQLite adapter. Prepare lazily so registration can precede schema creation in tests/startup. */
export function createInstitutionFeeRefundAuditRepository(database,{id=makeId}={}) {
  if(!database?.prepare)throw new TypeError("A SQLite-compatible database is required.");
  let insert;
  const statement=()=>insert??=database.prepare("INSERT INTO institution_fee_refund_audit(id,institution_id,refund_id,actor_user_id,action,details_json,created_at) VALUES(?,?,?,?,?,?,?)");
  return Object.freeze({
    append(input) {
      const event=validate(input);
      return statement().run(id(),event.institutionId,event.refundId,event.actorUserId,event.action,JSON.stringify(event.details??{}),event.createdAt);
    }
  });
}

/** Async PostgreSQL adapter accepts a transaction-scoped client. */
export function createPostgresInstitutionFeeRefundAuditRepository(client,{id=makeId}={}) {
  if(!client?.query)throw new TypeError("A PostgreSQL-compatible client is required.");
  return Object.freeze({
    async append(input) {
      const event=validate(input);
      return client.query(
        "INSERT INTO institution_fee_refund_audit(id,institution_id,refund_id,actor_user_id,action,details_json,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)",
        [id(),event.institutionId,event.refundId,event.actorUserId,event.action,JSON.stringify(event.details??{}),event.createdAt]
      );
    }
  });
}
