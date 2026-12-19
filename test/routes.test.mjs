import { auditOrder } from '../analysis/order.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { digest, hash } from '../pilot/freeze.mjs';
import { freezeRoutes, compareRoutes } from '../analysis/routes.mjs';

function setup() {
  const controls = {
    harnessSha256: hash('fixture'), systemPromptSha256: hash('same prompt'),
    toolsSha256: hash('none'), decodingSha256: hash('same'), limitsSha256: hash('same caps')
  };
  const config = {
    schema: 'fundlix-route-config@1', population: 'synthetic-fixture', studyId: 'test',
    controls, routes: { claude: null, gpt: { provider: 'fake', revision: 'gpt-test' },
      deepseek: { provider: 'mock', revision: 'deepseek-test' } }
  };
  const frozen = freezeRoutes(config);
  const capture = role => {
    const p = frozen.plans[role], { provider, revision } = config.routes[role];
    const { systemPromptSha256, toolsSha256, decodingSha256 } = controls;
    const { caseId, runId } = p.tickets[0];
    const answer = '107 USDm | FY2025 | A';
    return {
      schema: 'fundlix-pilot-evidence@1', planSha256: digest(p),
      observed: { systemPromptSha256, toolsSha256, decodingSha256, providerSha256: hash(provider),
        modelRevisionSha256: hash(revision) }, unknownReason: null,
      attempts: [{ caseId, runId, status: 'completed', answer, answerSha256: hash(answer),
        latencyMs: 12, costMicrosUsd: null, costEvidence: 'unknown', handling: null }]
    };
  };
  return [frozen, { schema: 'fundlix-route-evidence@1', planSha256: digest(frozen),
    evidence: { claude: null, gpt: capture('gpt'), deepseek: capture('deepseek') } }];
}

test('counterbalance each order five times and retain all missing slots without substitution', () => {
  const [p, e] = setup();
  const counts = Object.groupBy(p.order, r => r.roles.join('/'));
  assert.deepEqual(Object.values(counts).map(a => a.length), [5, 5, 5, 5, 5, 5]);
  const result = compareRoutes(p, e);
  assert.equal(result.planned, 90);
  assert.equal(result.reports.claude.status, 'NO_ROUTE');
  assert.equal(result.reports.claude.accuracy, null);
  assert.equal(result.reports.gpt.report.summary.passed, 1);
  assert.equal(result.reports.gpt.report.summary.costMicrosUsd.total, null);
  assert.equal(result.reports.gpt.report.summary.latencyMs.p95, 12);
  assert.deepEqual(result.pairs.map(x => x.unpaired), [30, 30, 29]);
  assert.equal(result.pairs[2].stats.bothPass, 1);
  assert.doesNotMatch(JSON.stringify(result), /107 USDm/);
  e.evidence.gpt = null;
  assert.equal(compareRoutes(p, e).reports.gpt.status, 'NO_CAPTURE');
});

test('reject changed controls, population, route aliases, stale runs and reused cohorts', () => {
  for (const mutate of [
    (p, e) => e.evidence.claude = e.evidence.gpt,
    (p, e) => e.evidence.gpt.attempts[0].runId = 'other',
    (p, e) => e.evidence.gpt.observed.decodingSha256 = hash('different'),
    (p, e) => e.evidence.gpt.observed.modelRevisionSha256 = hash('different'),
    (p, e) => e.evidence.gpt.observed.providerSha256 = hash('different'),
    p => p.config.population = 'operator-capture',
    p => p.config.studyId = 'revised',
    p => p.order.reverse(),
    p => p.config.routes.gpt.revision = 'gpt-latest'
  ]) {
    const [p, e] = setup();
    mutate(p, e);
    assert.throws(() => compareRoutes(p, e));
  }
});

test('audit order across routes without inferring submissions from role or capture order', () => {
  const [p, e] = setup();
  const ids = ['gpt', 'deepseek'].map(role => e.evidence[role].attempts[0].runId);
  const journal = { schema: 'fundlix-submissions@1', planSha256: digest(p), runIds: ids };
  const result = auditOrder(p, e, journal);
  assert.equal(result.status, 'PARTIAL');
  assert.equal(result.planned, 90);
  assert.equal(result.unavailable, 30);
  assert.equal(result.missing, 88);
  assert.equal(result.withoutSubmission, 0);
  assert.equal(result.withoutCapture, 0);
  assert.equal(auditOrder(p, e).status, 'UNKNOWN');
  ids.reverse();
  const reversed = auditOrder(p, e, journal);
  assert.equal(reversed.status, 'DEVIATION');
  assert.deepEqual(reversed.firstDeviation, {event: 2, ticket: 1, reason: 'OUT_OF_ORDER'});
  assert.doesNotMatch(JSON.stringify(reversed), /pilot-|107 USDm/);
  ids.reverse();
  ids.push(p.plans.gpt.tickets[1].runId);
  e.evidence.deepseek = null;
  assert.equal(auditOrder(p, e, journal).withoutCapture, 2);
  ids.push('unregistered');
  assert.throws(() => auditOrder(p, e, journal), /UNPLANNED_RUN/);
});
