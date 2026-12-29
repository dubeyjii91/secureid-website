export function ensureInstitutionFeeWaiverSchema(database){
  const refundTable=database.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='institution_fee_refund_requests'").get();
  if(!refundTable){
    database.exec(`
      CREATE TABLE institution_fee_refund_requests(
        id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
        payment_id TEXT NOT NULL REFERENCES institution_fee_payments(id) ON DELETE CASCADE,
        invoice_id TEXT NOT NULL REFERENCES institution_fee_invoices(id) ON DELETE CASCADE,
        student_user_id TEXT NOT NULL REFERENCES users(id),requested_by TEXT NOT NULL REFERENCES users(id),amount_paise INTEGER NOT NULL CHECK(amount_paise>0),
        reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN ('requested','approved','rejected','recorded')),
        idempotency_key TEXT NOT NULL,requested_at TEXT NOT NULL,updated_at TEXT NOT NULL,
        reviewed_by TEXT REFERENCES users(id),review_note TEXT,external_reference TEXT,recorded_at TEXT,
        UNIQUE(institution_id,idempotency_key)
      );
      CREATE INDEX IF NOT EXISTS idx_fee_refunds_queue ON institution_fee_refund_requests(institution_id,status,requested_at);
      CREATE INDEX IF NOT EXISTS idx_fee_refunds_payment ON institution_fee_refund_requests(payment_id,status);
      CREATE TABLE IF NOT EXISTS institution_fee_refund_audit(
        id TEXT PRIMARY KEY,institution_id TEXT NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
        refund_id TEXT NOT NULL REFERENCES institution_fee_refund_requests(id) ON DELETE CASCADE,
        actor_user_id TEXT NOT NULL REFERENCES users(id),action TEXT NOT NULL,details_json TEXT NOT NULL,created_at TEXT NOT NULL
      );
    `);
  }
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
  const waiverColumns=database.prepare("PRAGMA table_info(institution_fee_waivers)").all();
  if(!waiverColumns.some(column=>column.name==="scholarship_application_id"))
    database.exec("ALTER TABLE institution_fee_waivers ADD COLUMN scholarship_application_id TEXT");
  database.exec("CREATE INDEX IF NOT EXISTS idx_fee_waivers_scholarship ON institution_fee_waivers(scholarship_application_id,status)");
}
