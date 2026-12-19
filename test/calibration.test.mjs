import test from 'node:test';
import assert from 'node:assert/strict';
import { calibrate } from '../calibration/report.mjs';
import { example } from '../calibration/example.mjs';
import { digest, hash } from '../pilot/freeze.mjs';

test('scripted holdout preserves denominators, two matrices, order instability and uncertainty', () => {
  const { plan, votes } = example();
  const out = calibrate(plan, votes);
  assert.equal(out.advisory, true);
  assert.equal(out.population, 'synthetic-fixture');
  const h = out.splits.holdout;
  assert.equal(out.splits.development.planned, 2);
  assert.equal(h.planned, 10);
  assert.equal(h.firstAB, 5);
  assert.equal(h.firstBA, 5);
  assert.equal(h.resolved, 7);
  assert.equal(h.arbitrated, 1);
  assert.equal(h.unresolvedDisputes, 1);
  assert.equal(h.missingHuman, 2);
  assert.equal(h.missingOrder, 2);
  assert.equal(h.unstable, 1);
  assert.equal(h.humanHuman.matrix.unsupported.contradicted, 1);
  assert.equal(h.humanHuman.agreement.rate, 6 / 8);
  assert.equal(h.referenceJudge.matrix.contradicted.supported, 1);
  assert.equal(h.referenceJudge.agreement.rate, 3 / 5);
  assert.equal(h.referenceJudge.unpaired, 5);
  assert.equal(h.highRisk.confirmedProblems, 4);
  assert.equal(h.highRisk.noStableJudge, 1);
  assert.equal(h.highRisk.deferred, 1);
  assert.equal(h.highRisk.falseClearance.rate, 1 / 3);
  assert.equal(h.highRisk.missedOrUnresolved.rate, 3 / 4);
  const [lo, hi] = h.highRisk.falseClearance.wilson95;
  assert.ok(lo > 0.06 && lo < 0.062 && hi > 0.79 && hi < 0.8);
  assert.equal(h.byStratum.paraphrase.highRisk.falseClearance.rate, null);
  assert.equal(h.byStratum.paraphrase.highRisk.falseClearance.wilson95, null);
});

test('order disagreement is symmetric and no vote cannot imply approval', () => {
  const { plan, votes } = example();
  const a = calibrate(plan, votes);
  for (const v of votes.items) [v.ab, v.ba] = [v.ba, v.ab];
  const b = calibrate(plan, votes);
  assert.deepEqual(a.splits, b.splits);
  assert.notEqual(a.votesSha256, b.votesSha256);
  votes.items = [];
  const h = calibrate(plan, votes).splits.holdout;
  assert.equal(h.referenceJudge.agreement.rate, null);
  assert.equal(h.humanHuman.unpaired, 10);
  assert.equal(h.highRisk.unresolved, 7);
  assert.equal(h.missingOrder, 10);
});

test('changed model, judge criteria or settings require a fresh bound record', () => {
  for (const key of Object.keys(example().plan.judge)) {
    const { plan, votes } = example();
    const original = calibrate(plan, votes);
    plan.judge[key] = hash('other');
    assert.throws(() => calibrate(plan, votes), /PLAN_BINDING/);
    votes.planSha256 = digest(plan);
    assert.notEqual(calibrate(plan, votes).judgeSha256, original.judgeSha256);
  }
});

test('block development leakage, duplicate votes, conflicted review and invalid arbitration', () => {
  for (const mutate of [
    (p) => (p.items[2].family = p.items[0].family),
    (p) =>
      Object.assign(p.items[2], {
        answerSha256: p.items[0].answerSha256,
        sourcesSha256: p.items[0].sourcesSha256
      }),
    (p) => (p.reviewers[2] = p.reviewers[1]),
    (p) => (p.items[1].id = p.items[0].id),
    (p) => (p.items[1].risk = 'invalid'),
    (p) => (p.items[1].sourcesSha256 = 'invalid')
  ]) {
    const { plan, votes } = example();
    mutate(plan);
    votes.planSha256 = digest(plan);
    assert.throws(() => calibrate(plan, votes));
  }
  for (const mutate of [
    (v) => v.items.push(v.items[0]),
    (v) => (v.items[0].id = 'extra'),
    (v) => (v.items[0].first = 'agree'),
    (v) => (v.items[0].arbitration = 'supported'),
    (v) => (v.items[0].notes = 'extra')
  ]) {
    const { plan, votes } = example();
    mutate(votes);
    assert.throws(() => calibrate(plan, votes));
  }
});
