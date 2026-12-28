/**
 * Suggests a PostgreSQL type from SQLite's declared type affinity.
 * This is an inventory aid, not executable DDL: SQLite permits values whose
 * runtime storage class differs from the declared affinity.
 */
export function suggestPostgresType(sqliteDeclaredType) {
  const declared = String(sqliteDeclaredType || "").trim().toUpperCase();
  if (/INT/.test(declared)) {
    return { postgresType: "BIGINT", confidence: "affinity", note: "Review integer ranges and timestamp units before migration." };
  }
  if (/CHAR|CLOB|TEXT/.test(declared)) {
    return { postgresType: "TEXT", confidence: "affinity", note: "Review length and collation semantics before migration." };
  }
  if (/BLOB/.test(declared) || declared === "") {
    return { postgresType: "BYTEA", confidence: "affinity", note: "Confirm values are binary; SQLite columns without a declared type have BLOB affinity." };
  }
  if (/REAL|FLOA|DOUB/.test(declared)) {
    return { postgresType: "DOUBLE PRECISION", confidence: "affinity", note: "Review precision requirements and existing stored values." };
  }
  if (/BOOL/.test(declared)) {
    return { postgresType: "BOOLEAN", confidence: "review-required", note: "Validate existing values are only 0/1 or boolean equivalents." };
  }
  if (/DATE/.test(declared) && !/TIME/.test(declared)) {
    return { postgresType: "DATE", confidence: "review-required", note: "Confirm stored values use a date representation understood by PostgreSQL." };
  }
  if (/TIME|DATETIME|TIMESTAMP/.test(declared)) {
    return { postgresType: "TIMESTAMPTZ", confidence: "review-required", note: "Confirm timezone semantics and units; SecureID may store timestamps as integer milliseconds." };
  }
  if (/NUMERIC|DECIMAL/.test(declared)) {
    return { postgresType: "NUMERIC", confidence: "affinity", note: "Choose precision and scale after inspecting domain constraints." };
  }
  return { postgresType: "NUMERIC", confidence: "review-required", note: "Unknown SQLite declaration; inspect actual values and domain rules manually." };
}
