export const DATABASE_CALLSITE_PATTERNS = [
  ["sync-prepare", /\.prepare\s*\(/g],
  ["sync-exec", /\.exec\s*\(/g],
  ["sync-transaction", /\.transaction\s*\(/g],
  ["sqlite-schema-introspection", /\bsqlite_master\b|\bPRAGMA\s+(?:table_info|foreign_key_list|index_list|journal_mode|foreign_keys|busy_timeout)/gi],
  ["sqlite-insert-replace", /\bINSERT\s+OR\s+(?:REPLACE|IGNORE)\b/gi],
  ["sqlite-specific-function", /\b(?:datetime|strftime|last_insert_rowid)\s*\(/gi],
  ["database-import", /from\s+["'][^"']*database\.js["']/g],
  ["database-sync-import", /\bDatabaseSync\b/g],
];

export function analyzeDatabaseSource(source) {
  const findings = [];
  for (const [category, pattern] of DATABASE_CALLSITE_PATTERNS) {
    pattern.lastIndex = 0;
    const matches = [...source.matchAll(pattern)];
    if (!matches.length) continue;
    findings.push({
      category,
      count: matches.length,
      lines: [...new Set(matches.map((match) => source.slice(0, match.index).split("\n").length))],
    });
  }
  return findings;
}

export function summarizeDatabaseFindings(results) {
  const totals = Object.fromEntries(DATABASE_CALLSITE_PATTERNS.map(([category]) => [category, 0]));
  for (const result of results) {
    for (const finding of result.findings) totals[finding.category] += finding.count;
  }
  return {
    filesWithFindings: results.length,
    totals,
  };
}

export function formatDatabaseInventoryReport(report) {
  const lines = [
    "SecureID database call-site inventory",
    "Scanned " + report.filesScanned + " server files; " + report.filesWithFindings + " contain candidate indicators.",
    "",
    "Aggregate candidate counts:",
    ...Object.entries(report.totals).map(([name, count]) => "- " + name + ": " + count),
    "",
    "Per-file details (line numbers):",
  ];
  for (const item of report.files) {
    lines.push("", item.file);
    for (const finding of item.findings) {
      lines.push("  " + finding.category + ": " + finding.count + " [" + finding.lines.join(", ") + "]");
    }
  }
  lines.push("", "Scope: " + report.scope, report.safety);
  return lines.join("\\n");
}
