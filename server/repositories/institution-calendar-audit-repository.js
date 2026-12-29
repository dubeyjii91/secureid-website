import crypto from "node:crypto";
const makeId=()=>crypto.randomUUID();
export function createInstitutionCalendarAuditRepository(database,{id=makeId}={}){
 if(!database?.prepare)throw new TypeError("A SQLite-compatible database is required.");
 let insert;const statement=()=>insert??=database.prepare("INSERT INTO institution_calendar_audit(id,institution_id,actor_user_id,event_id,action,details_json,created_at) VALUES(?,?,?,?,?,?,?)");
 return Object.freeze({append({institutionId,actorUserId,eventId,action,details={},createdAt}){if(!institutionId||!actorUserId||!eventId||!action||!createdAt)throw new TypeError("Calendar audit events require institution, actor, event, action and timestamp fields.");return statement().run(id(),institutionId,actorUserId,eventId,action,JSON.stringify(details),createdAt);}});
}
