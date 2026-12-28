import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverRoot = path.join(root, "server");
const include = /\.mjs?$/;
const patterns = [
  ["sync-prepare", /\.prepare\s*\(/g],
  ["sync-exec", /\.exec\s*\(/g],
  ["sync-transaction", /\.transaction\s*\(/g],
  ["sqlite-schema-introspection", /\bsqlite_master\b|\bPRAGMA\s+(?:table_info|foreign_key_list|index_list|journal_mode|foreign_keys|busy_timeout)/gi],
  ["sqlite-insert-replace", /\bINSERT\s+OR\s+(?:REPLACE|IGNORE)\b/gi],
  ["sqlite-specific-function", /\b(?:datetime|strftime|last_insert_rowid)\s*\(/gi],
  ["database-import", /from\s+["'][^"']*database\.js["']/g],
  ["database-sync-import", /\bDatabaseSync\b/g],
];

async function filesIn(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    if (entry.name === "node_modules" || entry.name.startsWith(".")) continue;
    const full = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await filesIn(full));
    else if (include.test(entry.name)) files.push(full);
  }
  return files;
}

const files = (await filesIn(serverRoot)).sort();
const results = [];
const totals = Object.fromEntries(patterns.map(([name]) => [name, 0]));
for (const file of files) {
  const source = await readFile(file, "utf8");
  const relative = path.relative(root, file).split(path.sep).join("/");
  const findings = [];
  for (const [name, pattern] of patterns) {
    pattern.lastIndex = 0;
    const matches = [...source.matchAll(pattern)];
    if (matches.length) {
      totals[name] += matches.length;
      findings.push({
        category: name,
        count: matches.length,
        lines: [...new Set(matches.map((match) => source.slice(0, match.index).split("\n").length))],
      });
    }
  }
  if (findings.length) results.push({ file: relative, findings });
}
const report = {
  generatedAt: new Date().toISOString(),
  scope: "server/**/*.js and server/**/*.mjs; static lexical indicators, not a complete SQL parser",
  filesScanned: files.length,
  filesWithFindings: results.length,
  totals,
  files: results,
  safety: "Read-only source inspection. No database connection, credentials, row data, or filesystem writes.",
};
const json = process.argv.includes("--json");
if (json) console.log(JSON.stringify(report, null, 2));
else {
  console.log("SecureID database call-site inventory");
  console.log(\`Scanned \${report.filesScanned} server files; \${report.filesWithFindings} contain candidate indicators.\\n\`);
  for (const [name, count] of Object.entries(totals)) console.log(\`- \${name}: \${count}\`);
  console.log("\\nPer-file details (line numbers):");
  for (const item of results) {
    console.log(\`\\n\${item.file}\`);
    for (const finding of item.findings) console.log(\`  \${finding.category}: \${finding.count} [\${finding.lines.join(", ")}]\`);
  }
  console.log(\`\\nScope: \${report.scope}\`);
  console.log(report.safety);
}
