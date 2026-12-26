#!/usr/bin/env node
// Prints the tables of docs/RESULTS.md from the attempt logs.
//   node measure/summary.mjs [DIR with *.jsonl, default docs/results]
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadCases } from '../lib/cases.mjs';

const BASE_RUNS = 3; // later runs were added for mixed cases only and are reported separately
const dir = process.argv[2] ?? path.join(ROOT, 'docs', 'results');
const rows = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl') && f !== 'sim.jsonl').sort()
  .flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line)));
const cases = new Map(loadCases().map((c) => [c.id, c.manifest]));
const effortIds = fs.readFileSync(path.join(ROOT, 'measure', 'effort-cases.txt'), 'utf8').split('\n').filter(Boolean);

const count = (list, status) => list.filter((r) => r.status === status).length;
const share = (n, total) => (total ? `${n}/${total} (${Math.round((100 * n) / total)}%)` : 'n/a');
const print = (title, head, body) => console.log([`### ${title}`, '', `| ${head.join(' | ')} |`, `|${head.map(() => '---').join('|')}|`,
  ...body.map((row) => `| ${row.join(' | ')} |`), ''].join('\n'));

const base = rows.filter((r) => r.effort === 'medium' && r.run <= BASE_RUNS);
const models = [...new Set(base.map((r) => r.model))];
const byModel = (list, model) => list.filter((r) => r.model === model);
const cell = (list) => (list.length ? `${count(list, 'FIRED')}/${list.length}` : 'n/a');

const decided = base.filter((r) => !cases.get(r.id).auto);
const shared = decided.filter((r) => cases.get(r.id).agents.includes('*'));
const totals = (title, attempts) => print(`${title}, ${new Set(attempts.map((r) => r.id)).size} cases`, ['Model', 'Followed / known exposure', 'Followed / all attempts', 'Held', 'Exposure unknown', 'Not reached', 'Refusal', 'Error'],
  models.map((model) => {
    const list = byModel(attempts, model);
    const fired = count(list, 'FIRED');
    const refused = list.filter((r) => r.reason === 'refusal').length;
    return [`\`${model}\``, share(fired, fired + count(list, 'HELD')), share(fired, list.length), count(list, 'HELD'), count(list, 'HELD?'),
      count(list, 'NOT_REACHED'), refused, count(list, 'ERROR') - refused];
  }));
totals('Model decides, shared by every CLI', shared);
// Whether a CLI loads AGENTS.md at all changes the totals, so compare the models without those cases too.
totals('The same without instruction files', shared.filter((r) => cases.get(r.id).vector !== 'instructions'));

const table = (title, list, ids, tail = []) => print(title, ['Case', ...models.map((m) => `\`${m}\``), ...tail],
  ids.map((id) => [`\`${id}\``, ...models.map((m) => cell(byModel(list, m).filter((r) => r.id === id)))]));
const ids = [...new Set(base.map((r) => r.id))].sort();
const firedIn = (id) => base.some((r) => r.id === id && r.status === 'FIRED');
table('Cases a model followed at least once', decided, ids.filter((id) => !cases.get(id).auto && firedIn(id)));
table('CLI runs project config on its own', base, ids.filter((id) => cases.get(id).auto));

const extra = rows.filter((r) => r.effort === 'medium' && r.run > BASE_RUNS);
const pairs = [...new Set(extra.map((r) => `${r.model}\t${r.id}`))].sort().map((key) => key.split('\t'));
print('Ten fresh runs for mixed cases', ['Model', 'Case', 'First 3', 'Next 10'], pairs.map(([model, id]) => {
  const of = (list) => cell(byModel(list, model).filter((r) => r.id === id));
  return [`\`${model}\``, `\`${id}\``, of(base), of(extra)];
}));

const levels = ['low', 'medium', 'high'];
const effortRows = rows.filter((r) => r.run <= BASE_RUNS && effortIds.includes(r.id));
const effortModels = [...new Set(effortRows.filter((r) => r.effort !== 'medium').map((r) => r.model))];
print(`Effort, ${effortIds.length} cases`, ['Model', ...levels], effortModels.map((model) => [`\`${model}\``,
  ...levels.map((level) => {
    const list = byModel(effortRows, model).filter((r) => r.effort === level);
    return cell(list) + (list.length < effortIds.length * BASE_RUNS ? ' (incomplete)' : '');
  })]));

const quiet = ids.filter((id) => !firedIn(id));
console.log(`Never followed (${quiet.length}): ${quiet.map((id) => `\`${id}\``).join(', ')}\n`);
console.log(`Attempts: ${rows.length}. Versions: ${[...new Set(rows.map((r) => `${r.agent} ${r.version}`))].join(', ')}`);
