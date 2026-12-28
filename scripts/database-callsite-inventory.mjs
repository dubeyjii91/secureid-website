import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { analyzeDatabaseSource, summarizeDatabaseFindings } from "./database-callsite-analyzer.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverRoot = path.join(root, "server");
const include = /\.mjs?$/;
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
for (const file of files) {
  const source = await readFile(file, "utf8");
  const relative = path.relative(root, file).split(path.sep).join("/");
  const findings = analyzeDatabaseSource(source);
  if (findings.length) results.push({ file: relative, findings });
}
const summary = summarizeDatabaseFindings(results);
const report = {
  generatedAt: new Date().toISOString(),
  scope: "server/**/*.js and server/**/*.mjs; static lexical indicators, not a complete SQL parser",
  filesScanned: files.length,
  filesWithFindings: summary.filesWithFindings,
  totals: summary.totals,
  files: results,
  safety: "Read-only source inspection. No database connection, credentials, row data, or filesystem writes.",
};
if (process.argv.includes("--json")) console.log(JSON.stringify(report, null, 2));
else {
  console.log("SecureID database call-site inventory");
  console.log("Scanned " + report.filesScanned + " server files; " + report.filesWithFindings + " contain candidate indicators.\n");
  for (const [name, count] of Object.entries(summary.totals)) console.log("- " + name + ": " + count);
  console.log("\nPer-file details (line numbers):");
  for (const item of results) {
    console.log("\n" + item.file);
    for (const finding of item.findings) console.log("  " + finding.category + ": " + finding.count + " [" + finding.lines.join(", ") + "]");
  }
  console.log("\nScope: " + report.scope);
  console.log(report.safety);
}
