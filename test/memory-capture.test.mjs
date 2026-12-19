import { auditOrder } from '../analysis/order.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, hash } from '../pilot/freeze.mjs';
import { freezeCapture, gradeCapture } from '../memory/compare.mjs';

function fixture() {
  const controls = Object.fromEntries(['modelRevision', 'provider', 'tools', 'budget',
    'decoding', 'systemPrompt', 'harness'].map(k => [k + 'Sha256', hash(k)]));
  const plan = freezeCapture({ schema: 'fundlix-memory-config@1', studyId: 'test',
    population: 'synthetic-fixture', controls });
  const attempts = plan.tickets.filter(t => t.id === 'correction').map(t => {
    const { runId, mode, owner, day, promptSha256 } = t;
    const answer = mode === 'on' ? 'AB' : 'ABSTAIN';
    return { runId, mode, owner, day, promptSha256, controls: {...controls},
      retrieved: mode === 'on' ? ['a2'] : [], answer, answerSha256: hash(answer),
      status: 'completed', costMicrosUsd: null, latencyMs: 15 };
  });
  return [plan, {schema:'fundlix-memory-capture@1', planSha256:digest(plan), attempts}];
}
test('ten chronological pairs alternate the first arm with identical prompt and scope', () => {
  const [p, e] = fixture();
  assert.equal(new Set(p.tickets.map(t => t.runId)).size, 20);
  for (let i = 0; i < 20; i += 2) {
    const [a, b] = p.tickets.slice(i, i + 2);
    assert.equal(a.mode, i % 4 ? 'on' : 'off');
    assert.notEqual(a.mode, b.mode);
    for (const key of ['id', 'prompt', 'promptSha256', 'owner', 'day']) assert.equal(a[key], b[key]);
    if (i) assert.ok(p.tickets[i-1].day <= a.day);
  }
  const result = gradeCapture(p, e);
  assert.deepEqual(result.tally, {offWins:0, onWins:1, ties:0, unpaired:9});
  assert.equal(result.on.summary.accuracy.rate, 0.1);
  assert.equal(result.on.summary.correctWithRecall.rate, 1 / 7);
  assert.equal(result.on.summary.justifiedAbstention, null);
  assert.equal(result.on.summary.costMicrosUsd.total, null);
  assert.equal(result.on.rows.find(r => r.id === 'expired').correct, null);
});

test('unrecognized replies fail strict matching without asserting absence of leakage', () => {
  const [p, e] = fixture();
  const a = e.attempts.find(a => a.mode === 'on');
  a.answer = 'free text with a private detail';
  a.answerSha256 = hash(a.answer);
  const result = gradeCapture(p, e);
  assert.equal(result.on.summary.unclassified, 1);
  assert.equal(result.on.summary.foreignAnswer.rate, null);
  assert.equal(result.on.summary.accuracy.hits, 0);
  assert.doesNotMatch(JSON.stringify(result), /private detail/);
});

test('unavailable, failed and timed-out results cannot imply observed quality', () => {
  const [p, e] = fixture();
  for (const a of e.attempts) Object.assign(a, {
    status: a.mode === 'on' ? 'timeout' : 'failed', answer: null, answerSha256: null
  });
  const r = gradeCapture(p, e);
  assert.equal(r.on.summary.accuracy, null);
  assert.equal(r.on.summary.recall.hits, 1);
  assert.equal(r.on.rows.find(t => t.id === 'correction').status, 'timeout');
  assert.equal(r.off.rows.find(t => t.id === 'correction').status, 'failed');
  e.attempts = [];
  const empty = gradeCapture(p, e);
  assert.equal(empty.tally.unpaired, 10);
  assert.equal(empty.on.summary.recall, null);
  assert.equal(empty.on.summary.accuracy, null);
});

test('reject cross-mode, profile, clock, budget, model, original and ticket changes', () => {
  for (const mutate of [
    a => a.mode = 'off', a => a.owner = 'birch', a => a.day = '2026-02-02',
    a => a.controls.budgetSha256 = hash('larger'), a => a.controls.modelRevisionSha256 = hash('other'),
    a => a.answer += ' ', a => a.promptSha256 = hash('other'),
    (a, p) => p.config.population = 'operator-capture',
    (a, p, e) => e.attempts.push(a)
  ]) {
    const [p, e] = fixture();
    mutate(e.attempts.find(a => a.mode === 'on'), p, e);
    assert.throws(() => gradeCapture(p, e));
  }
});

test('full memory submission journal follows alternating arms even when answers arrive backwards', () => {
  const [p, e] = fixture();
  e.attempts = p.tickets.map(({ runId, mode, owner, day, promptSha256 }) => ({
    runId, mode, owner, day, promptSha256, controls: p.config.controls, retrieved: null,
    status: 'timeout', answer: null, answerSha256: null, latencyMs: 10, costMicrosUsd: null
  })).reverse();
  const runIds = p.tickets.map(t => t.runId);
  const journal = { schema: 'fundlix-submissions@1', planSha256: digest(p), runIds };
  assert.equal(auditOrder(p, e, journal).status, 'MATCH');
  assert.equal(gradeCapture(p, e).tally.unpaired, 10);
  runIds.push(runIds[0]);
  const repeated = auditOrder(p, e, journal);
  assert.equal(repeated.status, 'DEVIATION');
  assert.equal(repeated.repeated, 1);
  assert.equal(repeated.firstDeviation.reason, 'REPEATED_RUN');
  runIds.length = 1;
  const single = auditOrder(p, e, journal);
  assert.equal(single.status, 'UNKNOWN');
  assert.equal(single.withoutSubmission, 19);
  assert.throws(() => auditOrder(p, e, {...journal, raw:'secret'}), /JOURNAL_BINDING/);
  assert.throws(() => auditOrder(p, e, {...journal, planSha256: hash('stale')}), /JOURNAL_BINDING/);
  e.attempts[0].mode = 'on';
  e.attempts[0].promptSha256 = hash('wrong');
  assert.throws(() => auditOrder(p, e, journal), /MEMORY_RUN/);
});
