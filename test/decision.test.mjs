import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { decide } from '../analysis/decision.mjs';
import { example } from '../analysis/decision-example.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

const pair = scenario => [example(scenario, 'single'), example(scenario, 'multi')];
test('strict gain requires both simultaneous lower bounds', () => {
  const r = decide(...pair('gain'));
  assert.equal(r.decision, 'PASS');
  assert.deepEqual(r.reasons, ['BOTH_THRESHOLDS_MET']);
  assert.equal(r.overall.rightWins, 30);
  assert.equal(r.highRisk.rightWins, 10);
  assert.equal(r.highRisk.simultaneous95[0], 1 - Math.sqrt(2 * Math.log(80) / 10));
  assert.equal(r.overall.right.costMicrosUsd.total, null);
  assert.equal(r.advisory, true);
  r.policy.baseline.id = 'changed';
  assert.equal(decide(...pair('gain')).decision, 'PASS');
});
test('finite risk veto survives a ten-case net gain', () => {
  const r = decide(...pair('regression'));
  assert.equal(r.overall.rightMinusLeft.planned, 1 / 3);
  assert.equal(r.highRisk.leftWins, 10);
  assert.equal(r.decision, 'BLOCK');
  assert.deepEqual(r.reasons, ['RISK_REGRESSION']);
});
test('no discordance does not establish safety on ten cases', () => {
  const r = decide(...pair('tie'));
  assert.equal(r.decision, 'INCONCLUSIVE');
  assert.deepEqual(r.reasons, ['GAIN_UNPROVEN', 'NONINFERIORITY_UNPROVEN']);
  assert.equal(r.highRisk.mcnemarExactTwoSided, null);
});
test('missing evidence keeps the denominator and both uncertainty measures', () => {
  const r = decide(...pair('missing'));
  assert.equal(r.decision, 'INCONCLUSIVE');
  assert.deepEqual(r.reasons, ['EXCESS_MISSING']);
  assert.equal(r.overall.both, 27);
  assert.equal(r.overall.left.planned, 30);
  assert.deepEqual(r.overall.rightMinusLeft.bounds, [-0.1, 0.1]);
  assert.ok(r.overall.simultaneous95[0] < -0.1);
  assert.equal(r.overall.left.latencyMs.p95, 370);
  assert.equal(r.overall.left.costMicrosUsd.total, null);
});
test('one missing pair is allowed but its location matters', () => {
  const [a, b] = pair('gain');
  const missing = row => Object.assign(row, {
    status: 'missing', verdict: 'unscored', value: null, basis: null, references: null,
    abstained: null
  });
  missing(b.rows[0]);
  assert.equal(decide(a, b).decision, 'PASS');
  const c = example('gain', 'multi');
  missing(c.rows.at(-1));
  assert.equal(decide(a, c).decision, 'PASS');
  missing(a.rows.at(-1));
  assert.deepEqual(decide(a, c).highRisk.rightMinusLeft.bounds, [0.8, 1]);
  assert.deepEqual(decide(a, c).reasons, ['NONINFERIORITY_UNPROVEN']);
  missing(c.rows.at(-2));
  assert.deepEqual(decide(a, c).reasons, ['EXCESS_MISSING', 'SMALL_RISK_SAMPLE']);
});
test('reject swapped roles, mixed populations, changed manifests and contradictory rows', () => {
  const [a, b] = pair('gain');
  assert.deepEqual(decide(null, b).reasons, ['MISSING_REPORT']);
  for (const inputs of [[b, a], [a, a], [a, {...b, sourceType: 'operator-capture'}],
    [a, {...b, selectionSha256: a.planSha256}], [a, {...b, evidenceSha256: a.evidenceSha256}]]) {
    const r = decide(...inputs);
    assert.equal(r.decision, 'INCONCLUSIVE');
    assert.deepEqual(r.reasons, ['INCOMPATIBLE_MANIFEST']);
    assert.equal(r.overall, undefined);
  }
  for (const patch of [{value: false}, {group: 'gap'}, {status: 'missing'}, {latencyMs: -1}]) {
    const c = structuredClone(b);
    Object.assign(c.rows[0], patch);
    assert.deepEqual(decide(a, c).reasons, ['INVALID_ROWS']);
  }
});
test('CLI produces canonical redacted output from two files', t => {
  const dir = mkdtempSync(join(tmpdir(), 'decision-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const reports = pair('regression');
  reports[0].privateNote = 'hidden-test-string';
  const paths = reports.map((r, i) => {
    const path = join(dir, i + '.json');
    writeFileSync(path, selectionJson(r));
    return path;
  });
  const out = execFileSync(process.execPath, ['analysis/decision.mjs', ...paths], {encoding:'utf8'});
  assert.equal(out, selectionJson(decide(...reports)));
  assert.doesNotMatch(out, /hidden-test-string/);
});
