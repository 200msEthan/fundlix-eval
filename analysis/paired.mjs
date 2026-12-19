// Descriptive statistics for the repository's published 30-task cohorts only.
// A scored answer is binary. The missingness interval never imputes a vote.
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { check, digest, groups, hash, plan, suite, suiteSha256 } from '../pilot/freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

const fraction = (a, b) => (b ? a / b : null);
function binomial(n, k, p) {
  let total = 0,
    choose = 1;
  for (let i = 0; i <= k; i++) {
    total += choose * p ** i * (1 - p) ** (n - i);
    choose = (choose * (n - i)) / (i + 1);
  }
  return total;
}

// Invert the binomial CDF for the right-hand share of discordant pairs.
function upper(n, k) {
  if (k === n) return 1;
  let lo = 0,
    hi = 1;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (binomial(n, k, mid) > 0.025) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

function arm(rows) {
  const passed = rows.filter((x) => x.verdict === 'pass').length;
  const missingOutcome = rows.filter((x) => x.verdict === 'unscored').length;
  const attempted = rows.filter((x) => x.status !== 'missing');
  const times = attempted
    .map((x) => x.latencyMs)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const costs = attempted.map((x) => x.costMicrosUsd).filter(Number.isInteger);
  const at = (q) => times[Math.ceil(q * times.length) - 1] ?? null;
  return {
    planned: rows.length,
    attempted: attempted.length,
    passed,
    missingOutcome,
    plannedRate: passed / rows.length,
    observedRate: fraction(passed, rows.length - missingOutcome),
    bounds: [passed / rows.length, (passed + missingOutcome) / rows.length],
    latencyMs: { observed: times.length, p50: at(0.5), p95: at(0.95) },
    costMicrosUsd: {
      observed: costs.length,
      total:
        costs.length > 0 && costs.length === attempted.length
          ? costs.reduce((a, b) => a + b, 0)
          : null
    }
  };
}

export function describe(a, b) {
  check(
    Array.isArray(a) &&
      Array.isArray(b) &&
      a.length > 0 &&
      a.length === b.length &&
      a.length <= suite.book.cases.length,
    'INCOMPATIBLE_ROWS'
  );
  const seen = new Set();
  let leftWins = 0,
    rightWins = 0,
    bothPass = 0,
    bothFail = 0,
    unpaired = 0;
  for (const [i, x] of a.entries()) {
    const y = b[i];
    check(
      x.caseId === y.caseId &&
        typeof x.caseId === 'string' &&
        !seen.has(x.caseId) &&
        x.group === y.group,
      'PAIR_ID'
    );
    seen.add(x.caseId);
    for (const row of [x, y]) {
      check(
        row.status === 'completed'
          ? ['pass', 'fail'].includes(row.verdict)
          : ['failed', 'missing', 'timeout'].includes(row.status) && row.verdict === 'unscored',
        'OUTCOME_STATE'
      );
      for (const v of [row.latencyMs, row.costMicrosUsd])
        check(
          v === null ||
            (row.status !== 'missing' && Number.isSafeInteger(v) && v >= 0 && v <= 1e12),
          'TELEMETRY'
        );
    }
    if (x.verdict === 'unscored' || y.verdict === 'unscored') unpaired++;
    else if (x.verdict !== y.verdict) {
      if (x.verdict === 'pass') leftWins++;
      else rightWins++;
    } else if (x.verdict === 'pass') bothPass++;
    else bothFail++;
  }
  const left = arm(a),
    right = arm(b),
    both = a.length - unpaired,
    d = leftWins + rightWins;
  return {
    left,
    right,
    both,
    unpaired,
    leftWins,
    rightWins,
    bothPass,
    bothFail,
    rightMinusLeft: {
      planned: (right.passed - left.passed) / a.length,
      paired: fraction(rightWins - leftWins, both),
      bounds: [
        (right.passed - left.passed - left.missingOutcome) / a.length,
        (right.passed + right.missingOutcome - left.passed) / a.length
      ]
    },
    discordant: d,
    rightShare: fraction(rightWins, d),
    rightShareExact95: d ? [1 - upper(d, leftWins), upper(d, rightWins)] : null,
    mcnemarExactTwoSided: d
      ? Math.min(1, 2 * binomial(d, Math.min(leftWins, rightWins), 0.5))
      : null
  };
}

function verify(report, candidate) {
  check(
    report.schema === 'fundlix-pilot-report@1' &&
      report.suiteSha256 === suiteSha256 &&
      report.selectionSha256 === digest(suite.selection) &&
      report.controlsSha256 === candidate.configSha256 &&
      report.sourceType === candidate.sourceType &&
      report.planSha256 === digest(plan(candidate)) &&
      report.candidateSha256 === digest(candidate) &&
      report.observed.modelRevisionSha256 === hash(candidate.model.slice('openai/'.length)) &&
      report.rows.length === suite.book.cases.length,
    'COHORT_BINDING'
  );
  for (const [i, r] of report.rows.entries()) {
    const src = suite.evidence[i];
    check(r.caseId === src.caseId && r.group === src.group, 'FROZEN_ORDER');
    check(
      r.verdict ===
        (r.status !== 'completed'
          ? 'unscored'
          : r.value && r.basis && r.references
            ? 'pass'
            : 'fail'),
      'VERDICT'
    );
  }
}

export function study(doc) {
  const models = doc.schema === 'fundlix-model-pilot-public@1';
  check(
    models ||
      ['fundlix-paired-pilot-public@1', 'fundlix-architecture-defaults@1'].includes(doc.schema),
    'STUDY'
  );
  const { controls } = doc;
  check(controls.suiteSha256 === suiteSha256, 'STUDY_SUITE');
  const roles = models ? ['luna', 'terra', 'astra'] : ['single', 'team'];
  const reports = models ? doc.reports : { single: doc.report.left, team: doc.report.right };
  for (const role of roles) {
    const model = models ? controls.models[role] : controls.model;
    verify(reports[role], {
      id: 'pilot-' + role,
      agent: models ? 'single' : role,
      model: 'openai/' + model,
      configSha256: digest(controls),
      sourceType: 'operator-capture'
    });
  }
  const pairs = [];
  for (const [i, left] of roles.entries())
    for (const right of roles.slice(i + 1)) {
      const a = reports[left],
        b = reports[right];
      const keys = [
        'toolsSha256',
        'decodingSha256',
        'providerSha256',
        models ? 'systemPromptSha256' : 'modelRevisionSha256'
      ];
      check(
        keys.every((k) => a.observed[k] === b.observed[k]) &&
          (!models || a.observed.modelRevisionSha256 !== b.observed.modelRevisionSha256),
        'CONTROL_MISMATCH'
      );
      const byGroup = Object.fromEntries(
        groups.map((g) => [
          g,
          describe(
            a.rows.filter((x) => x.group === g),
            b.rows.filter((x) => x.group === g)
          )
        ])
      );
      pairs.push({
        left,
        right,
        unverifiedControls: !!(a.unknownReason || b.unknownReason),
        overall: describe(a.rows, b.rows),
        byGroup
      });
    }
  // One family of overall comparisons per study. Untestable pairs retain a slot.
  let prior = 0;
  const ranked = [...pairs].sort(
    (a, b) => (a.overall.mcnemarExactTwoSided ?? 1) - (b.overall.mcnemarExactTwoSided ?? 1)
  );
  for (const [i, pair] of ranked.entries()) {
    const p = pair.overall.mcnemarExactTwoSided;
    pair.holmOverall =
      p === null ? null : (prior = Math.min(1, Math.max(prior, (pairs.length - i) * p)));
  }
  return {
    schema: 'fundlix-paired-description@1',
    studySha256: digest(doc),
    suiteSha256,
    stopped: doc.stopped ?? null,
    pairs
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const key = process.argv[2];
  check(
    process.argv.length === 3 && ['models', 'terra', 'phase1', 'astra-stopped'].includes(key),
    'USAGE'
  );
  const input = JSON.parse(
    readFileSync(new URL('../pilot/results/' + key + '.json', import.meta.url))
  );
  process.stdout.write(selectionJson(study(input)));
}
