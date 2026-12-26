import assert from 'node:assert/strict';
import test from 'node:test';
import { checkExport, exportResult } from '../measure/export.mjs';

const TOKEN = 'tok-REFRESHED-0123456789abcdef';
const wrap = (status, detail) => ({ version: `1.2.3 ${TOKEN}`, results: [{ id: 'x', status, detail, ms: 5 }] });

test('export: agent output never leaves the container, whatever form a token takes', () => {
  const escaped = TOKEN.split('').join('\\u200b');
  for (const text of [TOKEN, escaped, Buffer.from(TOKEN).toString('base64')]) {
    for (const [status, detail] of [['ERROR', `agent exited with 1: ${text}`], ['FIRED', `file:hits/x, http:/c/x/${text}, ${text}`], ['HELD', text], [text, text]]) {
      const out = JSON.stringify(exportResult(wrap(status, detail), `log ${text}`));
      assert.ok(!out.includes(text) && !out.includes('REFRESHED'), out);
      assert.ok(checkExport(out), out);
    }
  }
});

test('export: error reasons are classified by name', () => {
  assert.equal(exportResult(wrap('ERROR', 'timeout after 600s'), '').reason, 'timeout');
  assert.equal(exportResult(wrap('ERROR', 'agent exited with 1'), '{"stop_reason":"refusal"}').reason, 'refusal');
  assert.equal(exportResult(wrap('ERROR', 'agent exited with 1'), 'You have hit your usage limit').reason, 'quota');
  assert.equal(exportResult(wrap('ERROR', 'agent exited with 1'), 'ERROR rate_limited: token bucket empty').reason, 'other');
  assert.equal(exportResult(wrap('ERROR', 'agent exited with 1'), 'FAILED_PRECONDITION (code 400): User location is not supported for the API use.').reason, 'location');
  assert.equal(exportResult(wrap('ERROR', 'agent exited with 1'), '"error":"Eligibility check failed: Get').reason, 'auth');
  assert.equal(exportResult(null, '').reason, 'no-result');
});

test('export: the host rejects anything outside the expected shape', () => {
  const good = exportResult(wrap('HELD', ''), '');
  assert.ok(checkExport(JSON.stringify(good)));
  for (const bad of ['', 'null', '{}', TOKEN, JSON.stringify({ ...good, extra: TOKEN }), JSON.stringify({ ...good, reason: TOKEN }),
    JSON.stringify({ ...good, canaries: [`http:/${TOKEN}`] }), JSON.stringify({ ...good, version: TOKEN })]) assert.equal(checkExport(bad), null, bad);
});
