import crypto from "node:crypto";
import { ensureInstitutionFeeInstallmentSchema, reconcileInstitutionFeeInstallments } from "./institution-fee-installments.js";

const id=()=>crypto.randomUUID();
const now=()=>new Date().toISOString();
const clean=(value,max=240)=>String(value??"").trim().slice(0,max);
const fail=(res,status,message,code)=>res.status(status).json({success:false,message,...(code?{code}:{})});

function atomic(database,operation){
  database.exec("BEGIN IMMEDIATE");
  try{const result=operation();database.exec("COMMIT");return result;}
  catch(error){try{database.exec("ROLLBACK");}catch{}throw error;}
}

export function registerInstitutionFeeWaivers({app,database,requireAuth,requireMfaProduction,enforceSameOrigin,getInstitutionMembership,hasInstitutionFeature}){
  database.exec(`
    CREATE TABLE IF NOT EXISTS institution_fee_waivers(
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES institution_fee_invoices(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id),
      amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
      category TEXT NOT NULL CHECK(category IN ('merit','need_based','government_scheme','staff_child','disability_support','other')),
      reason TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected')),
      idempotency_key TEXT NOT NULL,
      requested_by TEXT NOT NULL REFERENCES users(id),
      scholarship_application_id TEXT,
      reviewed_by TEXT REFERENCES users(id),
      review_note TEXT,
      requested_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(institution_id,idempotency_key)
    );
    CREATE INDEX IF NOT EXISTS idx_fee_waivers_invoice ON institution_fee_waivers(institution_id,invoice_id,status);
    CREATE INDEX IF NOT EXISTS idx_fee_waivers_queue ON institution_fee_waivers(institution_id,status,requested_at DESC);
    CREATE TABLE IF NOT EXISTS institution_fee_waiver_audit(
      id TEXT PRIMARY KEY,
      institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      waiver_id TEXT NOT NULL REFERENCES institution_fee_waivers(id) ON DELETE CASCADE,
      actor_user_id TEXT NOT NULL REFERENCES users(id),
      action TEXT NOT NULL,
      from_status TEXT,
      to_status TEXT,
      details_json TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_fee_waiver_audit_waiver ON institution_fee_waiver_audit(waiver_id,created_at);
  `);
  ensureInstitutionFeeInstallmentSchema(database);

  const invoiceBalance=(invoiceId,institutionId)=>{
    const row=database.prepare(`SELECT i.amount_paise AS amountPaise,
      COALESCE((SELECT SUM(p.amount_paise) FROM institution_fee_payments p WHERE p.invoice_id=i.id AND p.institution_id=i.institution_id),0) AS grossPaidPaise,
      COALESCE((SELECT SUM(r.amount_paise) FROM institution_fee_refund_requests r WHERE r.invoice_id=i.id AND r.institution_id=i.institution_id AND r.status='recorded'),0) AS refundedPaise,
      COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.invoice_id=i.id AND w.institution_id=i.institution_id AND w.status='approved'),0) AS approvedWaiverPaise,
      COALESCE((SELECT SUM(w.amount_paise) FROM institution_fee_waivers w WHERE w.invoice_id=i.id AND w.institution_id=i.institution_id AND w.status='requested'),0) AS pendingWaiverPaise
      FROM institution_fee_invoices i WHERE i.id=? AND i.institution_id=?`).get(invoiceId,institutionId);
    if(!row)return null;
    const paidPaise=Math.max(0,Number(row.grossPaidPaise)-Number(row.refundedPaise));
    const remainingBeforePending=Math.max(0,Number(row.amountPaise)-paidPaise-Number(row.approvedWaiverPaise));
    return {...row,paidPaise,remainingBeforePendingPaise:remainingBeforePending,availableForNewWaiverPaise:Math.max(0,remainingBeforePending-Number(row.pendingWaiverPaise)),outstandingPaise:remainingBeforePending};
  };

  app.get("/api/institutions/:institutionId/finance/waivers",requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||!["institution_admin","reviewer","read_only"].includes(member.role))return fail(res,403,"Institution finance access is required.");
      if(!hasInstitutionFeature(institutionId,"finance"))return fail(res,403,"Finance is not enabled.","FEATURE_NOT_ENTITLED");
      const rows=database.prepare(`SELECT w.id,w.invoice_id AS invoiceId,w.student_user_id AS studentUserId,u.email AS studentEmail,
        i.fee_head AS feeHead,w.amount_paise AS amountPaise,w.category,w.reason,w.status,w.review_note AS reviewNote,
        w.requested_by AS requestedBy,ru.email AS requesterEmail,w.scholarship_application_id AS scholarshipApplicationId,w.reviewed_by AS reviewedBy,vu.email AS reviewerEmail,
        w.requested_at AS requestedAt,w.updated_at AS updatedAt
        FROM institution_fee_waivers w JOIN users u ON u.id=w.student_user_id JOIN users ru ON ru.id=w.requested_by
        JOIN institution_fee_invoices i ON i.id=w.invoice_id LEFT JOIN users vu ON vu.id=w.reviewed_by
        WHERE w.institution_id=? ORDER BY CASE w.status WHEN 'requested' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,w.requested_at DESC LIMIT 500`).all(institutionId);
      res.setHeader("Cache-Control","private, no-store");
      res.json({success:true,canRequest:member.role==="institution_admin",canReview:member.role==="institution_admin",waivers:rows.map(row=>({...row,canReviewThis:member.role==="institution_admin"&&row.requestedBy!==req.user.id}))});
    }catch(error){next(error);}
  });

  app.post("/api/institutions/:institutionId/finance/invoices/:invoiceId/waivers",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128),invoiceId=clean(req.params.invoiceId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||member.role!=="institution_admin")return fail(res,403,"Only an active institution administrator can request a fee waiver.");
      if(!hasInstitutionFeature(institutionId,"finance"))return fail(res,403,"Finance is not enabled.","FEATURE_NOT_ENTITLED");
      const amountPaise=Number(req.body?.amountPaise),category=clean(req.body?.category,40),reason=clean(req.body?.reason,500),idempotencyKey=clean(req.get("Idempotency-Key")||req.body?.idempotencyKey,100);
      if(!Number.isSafeInteger(amountPaise)||amountPaise<1||!["merit","need_based","government_scheme","staff_child","disability_support","other"].includes(category)||reason.length<10||idempotencyKey.length<12)
        return fail(res,400,"Enter a valid waiver amount, category, reason (at least 10 characters) and unique idempotency key.");
      const result=atomic(database,()=>{
        const duplicate=database.prepare("SELECT id,status,amount_paise AS amountPaise FROM institution_fee_waivers WHERE institution_id=? AND idempotency_key=?").get(institutionId,idempotencyKey);
        if(duplicate)return {duplicate:true,waiver:duplicate};
        const invoice=database.prepare("SELECT id,student_user_id AS studentUserId,status FROM institution_fee_invoices WHERE id=? AND institution_id=?").get(invoiceId,institutionId);
        if(!invoice||invoice.status==="cancelled")throw Object.assign(new Error("Invoice was not found or is cancelled."),{status:404});
        const balance=invoiceBalance(invoiceId,institutionId);
        if(amountPaise>balance.availableForNewWaiverPaise)throw Object.assign(new Error("Waiver exceeds the remaining invoice balance after payments, refunds and pending or approved waivers."),{status:409});
        const timestamp=now(),waiverId=id();
        database.prepare("INSERT INTO institution_fee_waivers(id,institution_id,invoice_id,student_user_id,amount_paise,category,reason,status,idempotency_key,requested_by,requested_at,updated_at) VALUES(?,?,?,?,?,?,?,'requested',?,?,?,?)")
          .run(waiverId,institutionId,invoiceId,invoice.studentUserId,amountPaise,category,reason,idempotencyKey,req.user.id,timestamp,timestamp);
        database.prepare("INSERT INTO institution_fee_waiver_audit(id,institution_id,waiver_id,actor_user_id,action,from_status,to_status,details_json,created_at) VALUES(?,?,?,?,'requested',NULL,'requested',?,?)")
          .run(id(),institutionId,waiverId,req.user.id,JSON.stringify({amountPaise,category}),timestamp);
        return {duplicate:false,waiver:{id:waiverId,status:"requested",amountPaise}};
      });
      res.setHeader("Cache-Control","private, no-store");res.status(result.duplicate?200:201).json({success:true,...result});
    }catch(error){if(error.status)return fail(res,error.status,error.message);if(String(error?.code||"").includes("CONSTRAINT"))return fail(res,409,"This waiver request key has already been used.");next(error);}
  });

  app.patch("/api/institutions/:institutionId/finance/waivers/:waiverId",enforceSameOrigin,requireAuth,requireMfaProduction,(req,res,next)=>{
    try{
      const institutionId=clean(req.params.institutionId,128),waiverId=clean(req.params.waiverId,128),member=getInstitutionMembership(req.user.id,institutionId);
      if(!member||member.status!=="active"||member.role!=="institution_admin")return fail(res,403,"Only an active institution administrator can review fee waivers.");
      if(!hasInstitutionFeature(institutionId,"finance"))return fail(res,403,"Finance is not enabled.","FEATURE_NOT_ENTITLED");
      const status=clean(req.body?.status,16),reviewNote=clean(req.body?.reviewNote,500);
      if(!["approved","rejected"].includes(status)||reviewNote.length<3)return fail(res,400,"Choose approve or reject and provide a review note.");
      const result=atomic(database,()=>{
        const waiver=database.prepare("SELECT id,invoice_id AS invoiceId,student_user_id AS studentUserId,amount_paise AS amountPaise,status,requested_by AS requestedBy FROM institution_fee_waivers WHERE id=? AND institution_id=?").get(waiverId,institutionId);
        if(!waiver)throw Object.assign(new Error("Fee waiver request was not found."),{status:404});
        if(waiver.status!=="requested")throw Object.assign(new Error("This fee waiver has already been reviewed."),{status:409});
        if(waiver.requestedBy===req.user.id)throw Object.assign(new Error("The administrator who requested a waiver cannot approve or reject it."),{status:403});
        if(status==="approved"){
          const balance=invoiceBalance(waiver.invoiceId,institutionId);
          if(!balance||waiver.amountPaise>balance.remainingBeforePendingPaise)throw Object.assign(new Error("The invoice balance changed; this waiver can no longer be approved for its full amount."),{status:409});
          const otherPending=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE invoice_id=? AND institution_id=? AND status='requested' AND id<>?").get(waiver.invoiceId,institutionId,waiverId).n);
          if(waiver.amountPaise+Number(balance.approvedWaiverPaise)+otherPending+Number(balance.paidPaise)>Number(balance.amountPaise))throw Object.assign(new Error("Approving this waiver would exceed the invoice's remaining amount."),{status:409});
        }
        const timestamp=now();
        database.prepare("UPDATE institution_fee_waivers SET status=?,reviewed_by=?,review_note=?,updated_at=? WHERE id=? AND status='requested'").run(status,req.user.id,reviewNote,timestamp,waiverId);
        database.prepare("INSERT INTO institution_fee_waiver_audit(id,institution_id,waiver_id,actor_user_id,action,from_status,to_status,details_json,created_at) VALUES(?,?,?,?,?,?,?, ?,?)")
          .run(id(),institutionId,waiverId,req.user.id,"reviewed","requested",status,JSON.stringify({reviewNote}),timestamp);
        const updatedBalance=invoiceBalance(waiver.invoiceId,institutionId);
        const settledPaise=updatedBalance.paidPaise+updatedBalance.approvedWaiverPaise;
        const invoiceStatus=settledPaise>=Number(updatedBalance.amountPaise)?"paid":settledPaise>0?"partial":"unpaid";
        database.prepare("UPDATE institution_fee_invoices SET status=?,updated_at=? WHERE id=? AND institution_id=?").run(invoiceStatus,timestamp,waiver.invoiceId,institutionId);
        reconcileInstitutionFeeInstallments(database,institutionId,waiver.invoiceId);
        return {id:waiverId,status,amountPaise:waiver.amountPaise,reviewNote,invoiceStatus};
      });
      const balance=invoiceBalance(database.prepare("SELECT invoice_id FROM institution_fee_waivers WHERE id=?").get(waiverId).invoice_id,institutionId);
      res.setHeader("Cache-Control","private, no-store");res.json({success:true,waiver:result,balance});
    }catch(error){if(error.status)return fail(res,error.status,error.message);next(error);}
  });
}
