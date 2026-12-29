export function ensureInstitutionFeeInstallmentSchema(database){
  database.exec(`
    CREATE TABLE IF NOT EXISTS institution_fee_installments(
      id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
      invoice_id TEXT NOT NULL REFERENCES institution_fee_invoices(id) ON DELETE CASCADE,
      student_user_id TEXT NOT NULL REFERENCES users(id),installment_number INTEGER NOT NULL CHECK(installment_number BETWEEN 1 AND 12),
      amount_paise INTEGER NOT NULL CHECK(amount_paise>0),due_date TEXT NOT NULL,
      paid_paise INTEGER NOT NULL DEFAULT 0 CHECK(paid_paise>=0),waived_paise INTEGER NOT NULL DEFAULT 0 CHECK(waived_paise>=0),
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','partial','paid')),
      idempotency_key TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,paid_at TEXT,
      UNIQUE(invoice_id,installment_number)
    );
    CREATE INDEX IF NOT EXISTS idx_fee_installments_invoice ON institution_fee_installments(institution_id,invoice_id,due_date,installment_number);
    CREATE INDEX IF NOT EXISTS idx_fee_installments_student ON institution_fee_installments(institution_id,student_user_id,due_date,status);
    CREATE INDEX IF NOT EXISTS idx_fee_installments_idempotency ON institution_fee_installments(institution_id,idempotency_key);
  `);
}

export function reconcileInstitutionFeeInstallments(database,institutionId,invoiceId){
  const installments=database.prepare(`SELECT id,amount_paise AS amountPaise,installment_number AS installmentNumber
    FROM institution_fee_installments WHERE institution_id=? AND invoice_id=? ORDER BY due_date,installment_number`).all(institutionId,invoiceId);
  if(!installments.length)return [];
  const grossPaid=Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_payments WHERE institution_id=? AND invoice_id=?").get(institutionId,invoiceId).n);
  const tableExists=name=>Boolean(database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name));
  const refunded=tableExists("institution_fee_refund_requests")?Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_refund_requests WHERE institution_id=? AND invoice_id=? AND status='recorded'").get(institutionId,invoiceId).n):0;
  const approvedWaivers=tableExists("institution_fee_waivers")?Number(database.prepare("SELECT COALESCE(SUM(amount_paise),0) AS n FROM institution_fee_waivers WHERE institution_id=? AND invoice_id=? AND status='approved'").get(institutionId,invoiceId).n):0;
  let remainingPaid=Math.max(0,grossPaid-refunded),remainingWaived=approvedWaivers;
  const timestamp=new Date().toISOString();
  const update=database.prepare("UPDATE institution_fee_installments SET paid_paise=?,waived_paise=?,status=?,updated_at=?,paid_at=? WHERE id=?");
  const result=[];
  for(const installment of installments){
    const waived=Math.min(Number(installment.amountPaise),remainingWaived);remainingWaived-=waived;
    const paid=Math.min(Math.max(0,Number(installment.amountPaise)-waived),remainingPaid);remainingPaid-=paid;
    const settled=paid+waived>=Number(installment.amountPaise);
    const status=settled?"paid":paid+waived>0?"partial":"pending";
    update.run(paid,waived,status,timestamp,settled?timestamp:null,installment.id);
    result.push({...installment,paidPaise:paid,waivedPaise:waived,status});
  }
  return result;
}
