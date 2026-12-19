import test from 'node:test';
import assert from 'node:assert/strict';
import { review, cardsSha256 } from '../analysis/roadmap/review.mjs';
const answerSha256 = 'a'.repeat(64);
const mark = (value) => ({ value, basis: 'private quote' });
function sample(id = 'review-pause') {
  const answers = [{ id, answerSha256 }];
  const votes = ['privateA', 'privateB'].map((reviewer) => ({
    id,
    answerSha256,
    cardsSha256,
    reviewer,
    checks: [true, true, true, false].map(mark),
    veto: mark(false)
  }));
  return { answers, votes };
}
test('eight fixed slots, equal totals do not erase disagreement', () => {
  const s = sample();
  const r = review(s);
  assert.equal(r.planned, 8);
  assert.equal(r.counts.missingAnswer, 7);
  assert.equal(r.rows[0].score, 3);
  assert.doesNotMatch(JSON.stringify(r), /private|aaaaaa/);
  s.votes[1].checks.reverse();
  const before = review(s).rows[0];
  assert.equal(before.status, 'pending');
  assert.equal(before.score, null);
  s.decisions = [{ ...s.votes[1], reviewer: 'third' }];
  const after = review(s).rows[0];
  assert.deepEqual(after.initial, before.initial);
  assert.equal(after.score, 3);
});
test('veto, abstention and missing votes stay separate', () => {
  const s = sample('review-scope');
  for (const v of s.votes) v.checks[3] = mark(true);
  s.votes[0].veto = mark(true);
  assert.equal(review(s).counts.pending, 1);
  s.votes[1].veto = mark(true);
  assert.equal(review(s).counts.blocked, 1);
  s.votes[1].veto = mark(null);
  assert.equal(review(s).counts.pending, 1);
  s.votes.pop();
  assert.equal(review(s).counts.missingVote, 1);
});
test('reject unbound, duplicate or unsupported judgments', () => {
  for (const change of [
    { id: 'review-scope' },
    { reviewer: 'privateA' },
    { cardsSha256: 'x' },
    { answerSha256: 'x' },
    { veto: { value: false } }
  ]) {
    const s = sample();
    Object.assign(s.votes[1], change);
    assert.throws(() => review(s));
  }
  const s = sample();
  s.votes.push(s.votes[1]);
  assert.throws(() => review(s));
});
