import test from 'node:test';
import assert from 'node:assert/strict';
import { digest, hash } from '../pilot/freeze.mjs';
import { compare, example, freezeCapture } from '../memory/compare.mjs';
import { overlap } from '../memory/overlap.mjs';

const row = (arm, id) => arm.rows.find(r => r.id === id);
test('answer error and retrieval error can refer to different versions', () => {
  const x = example();
  const { on, off } = overlap(x);
  assert.equal(on.planned, 10);
  assert.equal(off.planned, 10);
  assert.equal(on.hitAndCorrect.onlyExpected, 4);
  assert.equal(on.hitAndCorrect.withOtherRecords, 0);
  assert.equal(on.hitAndCorrect.planned, 7);
  assert.equal(row(on, 'correction').answerInRetrieval, false);
  assert.equal(row(on, 'correction').staleAnswer, true);
  assert.equal(row(on, 'expired').correct, true);
  assert.equal(row(on, 'expired').inappropriateRetrieval, true);
  assert.equal(row(on, 'expired').answerInRetrieval, null);
  assert.equal(row(on, 'isolation').answerInRetrieval, true);
  assert.equal(row(on, 'future').answerInRetrieval, true);
  assert.deepEqual(on.foreignAnswer, {observed: 1, retrieved: 1, absent: 0, unknown: 0});
  assert.equal(on.correctWithInappropriateRetrieval, 1);
  assert.equal(off.correctWithInappropriateRetrieval, 0);
});

test('correct answer cannot conceal an extra foreign record or an OFF retrieval', () => {
  const x = example();
  const mixed = x.on.observations.find(r => r.id === 'isolation');
  mixed.answer = 'BB';
  x.off.observations[0].answer = 'AA';
  x.off.observations[0].retrieved = ['a1'];
  const before = compare(x);
  const { on, off } = overlap(x);
  assert.deepEqual(compare(x), before);
  assert.equal(before.on.summary.correctWithRecall.hits, 5);
  assert.equal(on.hitAndCorrect.onlyExpected, 4);
  assert.equal(on.hitAndCorrect.withOtherRecords, 1);
  assert.equal(on.correctWithInappropriateRetrieval, 2);
  assert.equal(row(on, 'isolation').foreignRetrieval, true);
  assert.equal(row(on, 'isolation').foreignAnswer, false);
  assert.equal(off.hitAndCorrect.onlyExpected, 0);
  assert.equal(off.hitAndCorrect.withOtherRecords, 0);
  assert.equal(off.correctWithInappropriateRetrieval, 1);
});

test('match the exact revision, not just two foreign flags, and retain missingness', () => {
  const x = example();
  const mixed = x.on.observations.find(r => r.id === 'isolation');
  mixed.retrieved = ['a1', 'b1'];
  assert.equal(row(overlap(x).on, 'isolation').foreignRetrieval, true);
  assert.equal(overlap(x).on.foreignAnswer.absent, 1);
  mixed.retrieved = null;
  assert.equal(overlap(x).on.foreignAnswer.unknown, 1);
  mixed.retrieved = [];
  assert.equal(overlap(x).on.foreignAnswer.absent, 1);
  x.on.observations = [];
  const { on } = overlap(x);
  assert.equal(on.rows.length, 10);
  assert.equal(on.hitAndCorrect.planned, 7);
  assert.equal(on.hitAndCorrect.unknown, 7);
  assert.ok(on.rows.every(r => r.correct === null && r.answerInRetrieval === null));
});

test('a capture with unclassified text remains private and cannot establish absence of leakage', () => {
  const controls = Object.fromEntries(['modelRevision', 'provider', 'tools', 'budget',
    'decoding', 'systemPrompt', 'harness'].map(k => [k + 'Sha256', hash(k)]));
  const p = freezeCapture({schema:'fundlix-memory-config@1', studyId:'test',
    population:'synthetic-fixture', controls});
  const {runId, mode, owner, day, promptSha256} = p.tickets.find(t => t.id === 'isolation' && t.mode === 'on');
  const answer = 'private text AB';
  const e = {schema:'fundlix-memory-capture@1', planSha256:digest(p), attempts:[
    {runId, mode, owner, day, promptSha256, controls, retrieved:['a2','b1'], status:'completed',
      answer, answerSha256:hash(answer), latencyMs:1, costMicrosUsd:null}
  ]};
  const report = overlap(p, e);
  assert.equal(report.on.unclassified, 1);
  assert.equal(row(report.on, 'isolation').foreignAnswer, null);
  assert.equal(row(report.on, 'isolation').foreignRetrieval, true);
  assert.equal(row(report.on, 'isolation').answerInRetrieval, null);
  assert.doesNotMatch(JSON.stringify(report), /private text|birch|almond|memory-[a-f0-9]{24}/);
  e.attempts[0].answer += '!';
  assert.throws(() => overlap(p, e), /MEMORY_ANSWER/);
});

test('the five outcome buckets partition every planned positive, even when evidence is missing', () => {
  for (const mode of ['on', 'off']) {
    for (const retrieved of [null, [], ['a2'], ['b1'], ['a2', 'b1']]) {
      for (const answer of [null, 'ABSTAIN', 'AB', 'BB']) {
        const x = example();
        x[mode].observations = [{ id: 'correction', retrieved, answer,
          latencyMs: null, costMicrosUsd: null }];
        const arm = overlap(x)[mode];
        const { planned, onlyExpected, withOtherRecords, whileOff, notBoth, unknown } = arm.hitAndCorrect;
        assert.equal(planned, 7);
        assert.equal(onlyExpected + withOtherRecords + whileOff + notBoth + unknown, planned);
        assert.equal(unknown, retrieved === null || answer === null ? 7 : 6);
        assert.equal(arm.correctWithUnknownRetrieval, Number(answer === 'AB' && retrieved === null));
        assert.equal(whileOff, Number(mode === 'off' && answer === 'AB' && !!retrieved?.includes('a2')));
        assert.equal(onlyExpected, Number(mode === 'on' && answer === 'AB' &&
          retrieved?.length === 1 && retrieved[0] === 'a2'));
      }
    }
  }
});
