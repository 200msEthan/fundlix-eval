import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, study } from '../analysis/paired.mjs';
const load = (key) =>
  JSON.parse(readFileSync(new URL('../pilot/results/' + key + '.json', import.meta.url)));
const rows = (values) =>
  values.map((x, i) => ({
    caseId: String(i),
    group: 'test',
    status: x === null ? 'missing' : 'completed',
    verdict: x === null ? 'unscored' : x ? 'pass' : 'fail',
    latencyMs: x === null ? null : 10,
    costMicrosUsd: null
  }));
test('all missingness bounds for three cases equal the extremes over every possible completion', () => {
  const choices = [0, 1, null];
  const expand = (a) => a.flatMap((x) => choices.map((y) => [...x, y]));
  const triples = expand(expand(expand([[]])));
  const sums = (v) =>
    v.reduce((a, x) => (x === null ? [...a, ...a.map((y) => y + 1)] : a.map((y) => y + x)), [0]);
  for (const a of triples)
    for (const b of triples) {
      const result = describe(rows(a), rows(b));
      const diffs = sums(a).flatMap((x) => sums(b).map((y) => (y - x) / 3));
      assert.deepEqual(result.rightMinusLeft.bounds, [Math.min(...diffs), Math.max(...diffs)]);
      assert.equal(result.unpaired + result.both, 3);
      assert.equal(
        result.leftWins + result.rightWins + result.bothPass + result.bothFail,
        result.both
      );
      assert.equal(result.left.plannedRate, a.filter(Boolean).length / 3);
    }
});
test('small exact paired test, reversal symmetry and no discordance', () => {
  const a = rows([1, 1, 1, 1, 1, 1]);
  const b = rows([0, 0, 0, 0, 0, 0]);
  const x = describe(a, b),
    y = describe(b, a);
  assert.equal(x.mcnemarExactTwoSided, 2 / 64);
  assert.equal(x.mcnemarExactTwoSided, y.mcnemarExactTwoSided);
  assert.equal(y.rightShareExact95[1], 1);
  assert.equal(x.rightShareExact95[0], 0);
  assert.ok(Math.abs(y.rightShareExact95[0] - Math.pow(0.025, 1 / 6)) < 1e-12);
  assert.equal(describe(a, a).mcnemarExactTwoSided, null);
  const none = describe(rows([null]), rows([null]));
  assert.equal(none.left.observedRate, null);
  assert.equal(none.rightMinusLeft.paired, null);
  assert.equal(none.rightShareExact95, null);
  assert.equal(none.left.costMicrosUsd.total, null);
  assert.equal(none.right.latencyMs.p50, null);
});
test('bind each published cohort, including incomplete experiments', () => {
  const [lt, la, ta] = study(load('models')).pairs;
  assert.equal(lt.holmOverall, 2 * lt.overall.mcnemarExactTwoSided);
  assert.equal(la.holmOverall, 3 * la.overall.mcnemarExactTwoSided);
  assert.equal(ta.holmOverall, 1);
  assert.equal(ta.overall.discordant, 1);
  const terra = study(load('terra')).pairs[0];
  assert.deepEqual(terra.overall.rightMinusLeft.bounds, [-1 / 30, 3 / 30]);
  assert.equal(terra.overall.rightMinusLeft.paired, 1 / 28);
  assert.equal(terra.overall.right.latencyMs.p50, 8646);
  assert.equal(terra.byGroup.gap.leftWins, 1);
  assert.equal(terra.overall.mcnemarExactTwoSided, 1);
  const early = study(load('phase1')).pairs[0];
  assert.equal(early.overall.mcnemarExactTwoSided, 0.6875);
  assert.equal(early.overall.right.observedRate, 10 / 25);
  const stopped = study(load('astra-stopped'));
  assert.equal(stopped.stopped, 'operator-cost');
  assert.equal(stopped.pairs[0].overall.unpaired, 22);
  assert.equal(stopped.pairs[0].holmOverall, null);
});
test('reject changed controls, stale bindings, mixed populations and contradictory rows', () => {
  for (const mutate of [
    (x) => (x.controls.model = 'another'),
    (x) => (x.report.right.planSha256 = x.report.left.planSha256),
    (x) => (x.report.right.selectionSha256 = 'bad'),
    (x) => (x.report.left.sourceType = 'synthetic-fixture'),
    (x) => (x.report.right.observed.toolsSha256 = 'other'),
    (x) => x.report.right.rows.reverse(),
    (x) => (x.report.left.rows[0].value = false),
    (x) => (x.report.left.rows[0].costMicrosUsd = -1)
  ]) {
    const data = load('terra');
    mutate(data);
    assert.throws(() => study(data));
  }
});
