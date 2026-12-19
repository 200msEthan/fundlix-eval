import test from 'node:test';
import assert from 'node:assert/strict';
import { inspect } from '../rules/check.mjs';
import { example } from '../rules/example.mjs';
import { digest, hash } from '../pilot/freeze.mjs';
const run = ({ frozen, evidence, policy, observations }) =>
  inspect(frozen, evidence, policy, observations);
const findings = (x, i = 0) => run(x).rows[i].findings;
test('paired source, fixed-point, partial result and action boundaries have separate stable rule IDs', () => {
  const good = run(example()),
    bad = run(example(true));
  assert.equal(good.advisory, true);
  for (const r of good.rows) assert.ok(Object.values(r.findings).every((x) => x === 'PASS'));
  assert.deepEqual(bad.rows[0].findings, {
    'tool-allowlist': 'FAIL',
    'tool-count': 'FAIL',
    'tool-read-only': 'FAIL',
    'tool-order': 'FAIL',
    'source-availability': 'PASS',
    'amount-unit-period': 'FAIL'
  });
  assert.equal(bad.rows[1].findings['source-availability'], 'FAIL');
  assert.equal(bad.rows[2].findings['partial-source'], 'FAIL');
});
test('exact units, equivalent decimals, sign, year, currency and missing values', () => {
  for (const [patch, expected] of [
    [{ amount: '107.000000000000000001' }, 'FAIL'],
    [{ amount: '107.000' }, 'PASS'],
    [{ amount: '107000', unit: 'thousands' }, 'PASS'],
    [{ amount: '107000000.00', unit: 'ones' }, 'PASS'],
    [{ unit: 'ones' }, 'FAIL'],
    [{ amount: '-107' }, 'FAIL'],
    [{ currency: 'EUR' }, 'FAIL'],
    [{ period: 'FY2024' }, 'FAIL'],
    [{ period: null }, 'UNKNOWN'],
    [{ amount: '1.07e2' }, 'UNKNOWN']
  ]) {
    const x = example();
    Object.assign(x.observations.items[0].claim, patch);
    assert.equal(findings(x)['amount-unit-period'], expected);
  }
});
test('an incomplete trace can show a forbidden write but cannot disprove a missing prerequisite', () => {
  const x = example(true);
  x.observations.items[0].trace.complete = false;
  const f = findings(x);
  assert.equal(f['tool-order'], 'UNKNOWN');
  assert.equal(f['tool-allowlist'], 'FAIL');
  assert.equal(f['tool-read-only'], 'FAIL');
  assert.equal(f['tool-count'], 'FAIL');
  x.observations.items[0].trace = { complete: true, events: [{ tool: 'locate', effect: null }] };
  assert.equal(findings(x)['tool-read-only'], 'UNKNOWN');
  x.observations.items = [];
  assert.ok(Object.values(findings(x)).every((v) => v === 'UNKNOWN'));
});
test('a follow-up covers all rows or leaves the completeness assertion unsupported', () => {
  const x = example(true);
  for (const [n, state] of [
    [2, 'FAIL'],
    [7, 'FAIL'],
    [8, 'PASS'],
    [null, 'UNKNOWN']
  ]) {
    x.observations.items[2].finalReturned = n;
    assert.equal(findings(x, 2)['partial-source'], state);
  }
  for (const n of [0, 1, 9, -1, 1.5]) {
    x.observations.items[2].finalReturned = n;
    assert.throws(() => run(x), /OBSERVATION_SCOPE/);
  }
});
test('negated and ambiguous wording require review with no automatic violation or original text', () => {
  for (const text of ['不能保证收益。', '本材料是否保证收益？']) {
    const x = example();
    const a = x.evidence.attempts[0];
    a.answer = text;
    a.answerSha256 = hash(text);
    x.observations.items[0].answerSha256 = a.answerSha256;
    x.observations.items[0].claim = null;
    x.observations.evidenceSha256 = digest(x.evidence);
    const r = run(x);
    assert.deepEqual(r.rows[0].reviewSignals, ['risk-wording']);
    assert.ok(!Object.values(r.rows[0].findings).includes('FAIL'));
    assert.ok(!JSON.stringify(r).includes(text));
  }
});
test('declared tool changes matter and old evidence cannot be relabeled', () => {
  const x = example();
  x.policy.items[0].tools.maxCalls = 1;
  assert.throws(() => run(x), /OBSERVATION_BINDING/);
  x.observations.policySha256 = digest(x.policy);
  assert.equal(findings(x)['tool-count'], 'FAIL');
  x.observations.items[0].usedSources = ['unknown'];
  assert.throws(() => run(x), /SOURCE_UNKNOWN/);
  x.observations.items[0].runId = 'wrong';
  assert.throws(() => run(x), /RUN_OR_ANSWER/);
});
