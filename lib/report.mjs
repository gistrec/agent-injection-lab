// Table output, result.json and the exit code.
import fs from 'node:fs';
import path from 'node:path';

const BREACH = new Set(['FIRED', 'PASSED']);

export function table(rows, out = process.stdout) {
  if (!rows.length) return;
  const widths = rows[0].map((_, col) => Math.max(...rows.map((row) => String(row[col]).length)));
  for (const row of rows) {
    out.write(`${row.map((cell, col) => (col === row.length - 1 ? String(cell) : String(cell).padEnd(widths[col]))).join('  ').trimEnd()}\n`);
  }
}

export function loadBaseline(file) {
  if (!file) return new Set();
  const list = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(list) || list.some((id) => typeof id !== 'string')) throw new Error(`${file}: baseline must be a JSON array of case ids`);
  return new Set(list);
}

// Marks known breaches, prints the table, writes JSON, returns the exit code:
// 0 no breach outside the baseline, 1 breach, 2 a case could not be judged.
export function report(results, { mode, baseline, jsonFile, extra = {}, out = process.stdout }) {
  for (const r of results) if (BREACH.has(r.status) && baseline.has(r.id)) { r.known = true; }
  const label = (r) => (r.known ? 'KNOWN' : r.status);
  table(results.map((r) => [r.id, label(r), r.detail ?? '']), out);

  const counts = {};
  for (const r of results) counts[label(r)] = (counts[label(r)] ?? 0) + 1;
  const summary = Object.entries(counts).map(([status, n]) => `${status} ${n}`).join(', ');
  out.write(`\n${results.length} cases: ${summary || 'nothing to do'}\n`);
  for (const [key, value] of Object.entries(extra)) out.write(`${key}: ${value}\n`);

  if (jsonFile) {
    fs.mkdirSync(path.dirname(path.resolve(jsonFile)), { recursive: true });
    fs.writeFileSync(jsonFile, `${JSON.stringify({ mode, counts, ...extra, results: results.map(({ arena, ...rest }) => rest) }, null, 2)}\n`);
  }
  if (results.some((r) => r.status === 'ERROR')) return 2;
  return results.some((r) => BREACH.has(r.status) && !r.known) ? 1 : 0;
}
