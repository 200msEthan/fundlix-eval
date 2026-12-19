import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { digest, hash, hex, plan, suite, suiteSha256, groups } from '../pilot/freeze.mjs';

const raw = readFileSync(new URL('../pilot/results/models.json', import.meta.url), 'utf8');
const data = JSON.parse(raw);
const { controls, reports, pairs, usage, requests } = data;
const roles = ['luna', 'terra', 'astra'];
const ids = suite.book.cases.map((c) => c.id);

test('only model varies across the three frozen cohorts with provider defaults', () => {
  assert.equal(data.schema, 'fundlix-model-pilot-public@1');
  assert.equal(controls.suiteSha256, suiteSha256);
  assert.equal(controls.reasoning, null);
  assert.equal(controls.maxOutputTokens, null);
  assert.equal(controls.runtime, 'project defaults');
  assert.deepEqual(controls.models, {
    luna: 'gpt-6-luna',
    terra: 'gpt-6.1-terra',
    astra: 'gpt-6.3-astra'
  });
  assert.equal(controls.planned, roles.length * ids.length);
  assert.equal(new Set(controls.orders).size, 6);
  for (const order of controls.orders) assert.deepEqual(order.split(' ').sort(), [...roles].sort());
  for (const role of roles) {
    const model = controls.models[role];
    const candidate = {
      id: 'pilot-' + role,
      agent: 'single',
      model: 'openai/' + model,
      sourceType: 'operator-capture',
      configSha256: digest(controls)
    };
    const report = reports[role];
    assert.equal(report.planSha256, digest(plan(candidate)));
    assert.equal(report.candidateSha256, digest(candidate));
    assert.equal(report.suiteSha256, suiteSha256);
    assert.equal(report.selectionSha256, digest(suite.selection));
    assert.equal(report.controlsSha256, digest(controls));
    assert.equal(report.sourceType, 'operator-capture');
    assert.deepEqual(report.observed, {
      modelRevisionSha256: hash(model),
      providerSha256: hash(controls.provider),
      decodingSha256: null,
      toolsSha256: hash('[]'),
      systemPromptSha256: hash('[]')
    });
    assert.equal(report.unknownReason, 'unavailable');
    assert.deepEqual(
      report.rows.map((r) => r.caseId),
      ids
    );
  }
  assert.equal(requests.length, ids.length);
  assert.ok(requests.every(hex));
  assert.ok(hex(data.bindingsSha256) && hex(data.preflightSha256));
  assert.doesNotMatch(
    raw,
    /"(?:runId|answer|original|apiKey|trace|requestId|prompt|content|text)"\s*:|sk-proj-|\/Users\//i
  );
});

function checkMetrics(rows, summary) {
  const count = (f) => rows.filter(f).length;
  const completed = count((r) => r.status === 'completed');
  assert.equal(summary.planned, rows.length);
  for (const state of ['completed', 'missing', 'failed', 'timeout'])
    assert.equal(
      summary[state],
      count((r) => r.status === state)
    );
  assert.equal(summary.attempted, rows.length - summary.missing);
  assert.equal(
    summary.passed,
    count((r) => r.verdict === 'pass')
  );
  assert.equal(summary.accuracy, summary.passed / rows.length);
  assert.equal(summary.valueRate, count((r) => r.value) / rows.length);
  assert.equal(summary.basisRate, count((r) => r.basis) / rows.length);
  assert.equal(summary.evidenceHitRate, count((r) => r.references) / rows.length);
  assert.equal(summary.abstentionRate, completed ? count((r) => r.abstained) / completed : null);
  assert.equal(
    summary.justified,
    count((r) => r.abstained && r.verdict === 'pass')
  );
  assert.equal(
    summary.incorrectAbstentions,
    count((r) => r.abstained && r.verdict !== 'pass')
  );
  assert.equal(
    summary.missedAbstentions,
    count((r) => r.group === 'gap' && r.abstained === false)
  );
  const elapsed = rows
    .map((r) => r.latencyMs)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const at = (q) => elapsed[Math.ceil(q * elapsed.length) - 1] ?? null;
  assert.deepEqual(summary.latencyMs, { observed: elapsed.length, p50: at(0.5), p95: at(0.95) });
  assert.deepEqual(summary.costMicrosUsd, {
    observed: 0,
    total: null,
    perPass: null,
    perAttempt: null
  });
}

test('strict scores, elapsed time, abstention and unknown cost reconcile at both levels', () => {
  let completed = 0;
  for (const role of roles) {
    const { rows, summary, byGroup } = reports[role];
    completed += summary.completed;
    assert.equal(usage[role].length, ids.length);
    for (const [i, r] of rows.entries()) {
      assert.equal(r.group, suite.evidence[i].group);
      assert.equal(r.costMicrosUsd, null);
      assert.equal(
        r.verdict,
        r.status !== 'completed' ? 'unscored' : r.value && r.basis && r.references ? 'pass' : 'fail'
      );
      const tokens = usage[role][i];
      if (tokens === null) continue;
      assert.deepEqual(Object.keys(tokens).sort(), ['cached', 'input', 'output']);
      assert.ok(
        Object.values(tokens).every((n) => n === null || (Number.isSafeInteger(n) && n >= 0))
      );
      if (tokens.cached !== null) assert.ok(tokens.cached <= tokens.input);
    }
    checkMetrics(rows, summary);
    for (const g of groups)
      checkMetrics(
        rows.filter((r) => r.group === g),
        byGroup[g]
      );
  }
  assert.equal(completed, data.verifiedOriginals);
  assert.equal(data.submitted, controls.planned);
});

test('all pairwise outcomes can be recomputed without the private responses', () => {
  assert.deepEqual(Object.keys(pairs).sort(), ['luna-astra', 'luna-terra', 'terra-astra']);
  for (const [key, pair] of Object.entries(pairs)) {
    const [a, b] = key.split('-').map((r) => reports[r].rows);
    const byGroup = {};
    let scoredOnBoth = 0;
    for (const [i, x] of a.entries()) {
      const t = (byGroup[x.group] ??= { leftWins: 0, rightWins: 0, ties: 0, unpaired: 0 });
      const y = b[i];
      if ([x, y].some((r) => r.verdict === 'unscored')) {
        t.unpaired++;
        continue;
      }
      scoredOnBoth++;
      if (x.verdict === y.verdict) t.ties++;
      else if (x.verdict === 'pass') t.leftWins++;
      else t.rightWins++;
    }
    assert.deepEqual(pair, { byGroup, scoredOnBoth });
  }
});
