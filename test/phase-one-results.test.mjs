import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, hex, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';

const load = (file) => readFileSync(new URL('../pilot/results/' + file, import.meta.url), 'utf8');
const release = JSON.parse(load('phase1.json'));
const { report, controls, matrix } = release;
const arms = [report.left, report.right];
const ids = suite.book.cases.map((c) => c.id);

test('published pilot matches both frozen candidate plans and excludes private material', () => {
  assert.equal(release.schema, 'fundlix-paired-pilot-public@1');
  assert.equal(controls.suiteSha256, suiteSha256);
  assert.equal(matrix.selectionSha256, digest(suite.selection));
  assert.deepEqual(matrix.caseIds, [...ids].sort());
  assert.equal(matrix.plannedResultSlots, 60);
  assert.equal(report.axis, 'agent');
  assert.equal(report.unverifiedControls, true);
  assert.ok(hex(release.bindingsSha256) && hex(release.preflightSha256));
  for (const [index, arm] of arms.entries()) {
    const { id, agent, model } = matrix.candidates[index];
    assert.equal(model, 'openai/' + controls.model);
    const candidate = {
      id,
      agent,
      model,
      sourceType: 'operator-capture',
      configSha256: digest(controls)
    };
    assert.equal(arm.sourceType, candidate.sourceType);
    assert.equal(arm.planSha256, digest(plan(candidate)));
    assert.equal(arm.candidateSha256, digest(candidate));
    assert.equal(arm.selectionSha256, matrix.selectionSha256);
    assert.equal(arm.suiteSha256, suiteSha256);
    assert.deepEqual(
      arm.rows.map((r) => r.caseId),
      ids
    );
    for (const r of arm.rows) {
      assert.deepEqual(Object.keys(r).sort(), [
        'abstained',
        'basis',
        'caseId',
        'costMicrosUsd',
        'group',
        'latencyMs',
        'references',
        'rules',
        'status',
        'value',
        'verdict'
      ]);
      assert.equal(r.costMicrosUsd, null);
      assert.ok(Number.isSafeInteger(r.latencyMs) && r.latencyMs > 0);
      assert.equal(
        r.verdict,
        r.status !== 'completed' ? 'unscored' : r.value && r.basis && r.references ? 'pass' : 'fail'
      );
    }
  }
  assert.doesNotMatch(
    load('phase1.json'),
    /"(?:runId|answer|original|apiKey|trace|requestId|prompt)"\s*:|sk-proj-|\/Users\//i
  );
});

test('published coverage, cost, latency and abstention retain the original planned population', () => {
  for (const arm of arms) {
    const { summary: s, rows } = arm;
    const count = (f) => rows.filter(f).length;
    assert.equal(s.planned, 30);
    assert.equal(s.attempted, 30);
    for (const status of ['completed', 'failed', 'missing', 'timeout'])
      assert.equal(
        s[status],
        count((r) => r.status === status)
      );
    assert.equal(s.coverage, s.completed / 30);
    assert.equal(
      s.passed,
      count((r) => r.verdict === 'pass')
    );
    assert.equal(s.accuracy, s.passed / 30);
    assert.equal(s.valueRate, count((r) => r.value) / 30);
    assert.equal(s.basisRate, count((r) => r.basis) / 30);
    assert.equal(s.evidenceHitRate, count((r) => r.references) / 30);
    assert.equal(s.abstentionRate, count((r) => r.abstained) / s.completed);
    assert.equal(
      s.justified,
      count((r) => r.abstained && r.verdict === 'pass')
    );
    assert.equal(
      s.incorrectAbstentions,
      count((r) => r.abstained && r.verdict !== 'pass')
    );
    const times = rows.map((x) => x.latencyMs).sort((a, b) => a - b);
    assert.deepEqual(s.latencyMs, { observed: 30, p50: times[14], p95: times[28] });
    assert.deepEqual(s.costMicrosUsd, { observed: 0, total: null, perAttempt: null, perPass: null });
  }
  assert.equal(release.forwarded, 30);
  assert.equal(
    release.verifiedOriginals,
    release.forwarded + arms[0].summary.completed + arms[1].summary.completed
  );
  assert.equal(
    release.workMarkers,
    arms[0].summary.attempted + arms[1].summary.attempted + release.forwarded
  );
  assert.ok(release.workMarkers <= controls.maxRequests);
  assert.deepEqual(
    arms.map((a) => a.summary.passed),
    [8, 10]
  );
  assert.deepEqual(
    arms[1].rows.filter((r) => r.status === 'failed').map((r) => r.caseId),
    ['exposure', 'current-ratio', 'pnl', 'late', 'period']
  );
});

test('published per-stratum outcomes and all rendered rows match the original verdicts', () => {
  const markdown = load('README.md');
  const tally = {};
  const fmt = (x) => (x.verdict === 'unscored' ? '—' : x.verdict) + ' ' + x.latencyMs;
  for (const [i, a] of report.left.rows.entries()) {
    const b = report.right.rows[i];
    assert.equal(a.group, suite.evidence[i].group);
    assert.equal(a.group, b.group);
    const t = (tally[a.group] ??= { leftWins: 0, rightWins: 0, ties: 0, unpaired: 0 });
    if (a.verdict === 'unscored' || b.verdict === 'unscored') t.unpaired++;
    else if (a.verdict === b.verdict) t.ties++;
    else if (a.verdict === 'pass') t.leftWins++;
    else t.rightWins++;
    assert.ok(markdown.includes('| ' + a.caseId + ' | ' + fmt(a) + ' | ' + fmt(b) + ' |'));
  }
  assert.deepEqual(report.byGroup, tally);
  assert.equal(report.pair.scoredOnBoth, 30 - Object.values(tally).reduce((n, g) => n + g.unpaired, 0));
});
