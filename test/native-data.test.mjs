import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture, inspectNative } from '../rules/native-data.mjs';
import { digest, hash } from '../pilot/freeze.mjs';

test('three frozen cases preserve their denominator without leaking private records', () => {
  const d = fixture(),
    r = inspectNative(d);
  assert.equal(r.planned, 3);
  assert.equal(r.qualified, 3);
  assert.equal(r.population, 'synthetic');
  assert.doesNotMatch(JSON.stringify(r), /synthetic-lookup|4\.31|NY Fed|newyorkfed/);
  d.attempts = [];
  const m = inspectNative(d);
  assert.equal(m.unknown, 3);
  assert.equal(m.unknownDispatch, 3);
  assert.equal(m.sent, 0);
  assert.equal(m.qualified, 0);
});
test('the right words alone cannot prove a native read, and partial traces stay unknown', () => {
  const d = fixture();
  d.attempts[0].trace = null;
  d.attempts[1].trace.complete = false;
  d.attempts[2].path = 'text-only';
  const r = inspectNative(d);
  assert.deepEqual(
    r.cases.map((x) => x.result),
    ['unknown', 'unknown', 'fail']
  );
  assert.equal(r.qualified, 0);
});
test('wrong unit, snapshot, source, missing observation, time, scope or call fails even if rehashed', () => {
  for (const edit of [
    { unit: 'bps' },
    { value: '4.32' },
    { source: 'https://example.org/' },
    { effect: 'write' },
    { requestedOn: '2025-01-04' },
    { observedOn: null },
    { tool: 'other' },
    { retrievedAt: '2026-02-29T00:00:00.000Z' },
    { runId: 'wrong' }
  ]) {
    const d = fixture(),
      t = d.attempts[0].trace;
    Object.assign(t.calls[0], edit);
    t.citations[0].sourceSha256 = digest(t.calls[0]);
    assert.equal(inspectNative(d).cases[0].result, 'fail');
  }
  const d = fixture();
  d.attempts[1].trace.calls[0].value = '0';
  d.attempts[2].trace.calls.push(d.attempts[0].trace.calls[0]);
  assert.equal(inspectNative(d).failed, 2);
});
test('reject replay, mixed runs, unlinked references and substituted original bytes', () => {
  for (const alter of [
    (a) => (a.original.runId = 'another'),
    (a) => (a.trace.runId = 'other'),
    (a) => (a.trace.citations[0].callId = 'other'),
    (a) => (a.trace.answerSha256 = hash('x')),
    (a) => (a.original.text += ' '),
    (a) => (a.trace.calls = []),
    (a) => (a.questionSha256 = hash('different'))
  ]) {
    const d = fixture();
    alter(d.attempts[0]);
    assert.equal(inspectNative(d).failed, 1);
  }
  const d = fixture();
  d.attempts[1].runId = d.attempts[0].runId;
  assert.throws(() => inspectNative(d), /ATTEMPT_BINDING/);
  assert.throws(() => inspectNative({ ...fixture(), planSha256: 'bad' }), /PLAN_BINDING/);
});
test('separate missing originals from dispatches and unobserved calls', () => {
  const d = fixture();
  d.attempts[0].original = null;
  d.attempts[1].sent = false;
  d.attempts[1].original = null;
  d.attempts[1].trace = null;
  d.attempts.pop();
  const r = inspectNative(d);
  assert.deepEqual(
    [r.sent, r.unknownDispatch, r.originals, r.qualified, r.unknown],
    [1, 1, 0, 0, 3]
  );
});

test('the casebook stays fixed and operator imports require an independent pin', () => {
  const d = fixture();
  assert.equal(d.planSha256, '9c2127038b49e8a0042d2c6ba27c88616a868b1e01dc5e15c94d17254bad3fa9');
  d.population = 'operator-capture';
  assert.throws(() => inspectNative(d), /CAPTURE_BINDING/);
  assert.throws(() => inspectNative(d, digest(d)), /ATTEMPT_BINDING/);
  const row = d.attempts[2];
  d.attempts = [row];
  row.runId = row.original.runId = row.trace.runId = 'local-test-only';
  const pin = digest(d);
  assert.equal(inspectNative(d, pin).originals, 1);
  row.trace.complete = false;
  assert.throws(() => inspectNative(d, pin), /CAPTURE_BINDING/);
});
