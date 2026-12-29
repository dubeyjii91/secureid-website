import crypto from "node:crypto";

const makeId=()=>crypto.randomUUID();

/** SQLite audit adapter. The caller owns the surrounding transaction. */
export function createInstitutionExamRevaluationAuditRepository(database,{id=makeId}={}) {
 if(!database?.prepare)throw new TypeError("A SQLite-compatible database is required.");
 let insert;
 const statement=()=>insert??=database.prepare("INSERT INTO institution_exam_revaluation_audit(id,institution_id,request_id,actor_user_id,action,details_json,created_at) VALUES(?,?,?,?,?,?,?)");
 return Object.freeze({append(event){
  if(!event?.institutionId||!event?.requestId||!event?.actorUserId||!event?.action||!event?.createdAt)throw new TypeError("Exam revaluation audit events require institution, request, actor, action and timestamp fields.");
  return statement().run(id(),event.institutionId,event.requestId,event.actorUserId,event.action,JSON.stringify(event.details??{}),event.createdAt);
 }});
}
