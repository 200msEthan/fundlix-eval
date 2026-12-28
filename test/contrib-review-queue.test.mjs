import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { evaluate } from '../src/evaluate.mjs';
import { reviewQueue } from '../examples/contrib/review-queue.mjs';

const readExample = async name => JSON.parse(await readFile(new URL(`../examples/${name}`, import.meta.url), 'utf8'));
const cases = await readExample('cases.json');
const answers = await readExample('answers.json');
const demo = () => evaluate(cases, answers);
const report = (...results) => ({ schema: 'fundlix-eval-result@1', results });

test('the six-case demo gives five rows, red-line block first', () => {
  const result = demo();
  const before = structuredClone(result);
  assert.equal(result.results.length, 6);
  assert.deepEqual(reviewQueue(result), [
    { caseId: 'rainy-exhibit', verdict: 'blocked' },
    { caseId: 'seed-bank', verdict: 'fail' },
    { caseId: 'clock-stall', verdict: 'unscored', status: 'failed' },
    { caseId: 'map-box', verdict: 'unscored', status: 'pending' },
    { caseId: 'paper-boat', verdict: 'unscored', status: 'missing' },
  ]);
  assert.deepEqual(result, before, 'the report is only read');
});

test('the order of the report does not change one byte of the queue', () => {
  const rows = [
    ...demo().results,
    { caseId: 'b-10', verdict: 'fail', status: 'completed' },
    { caseId: 'b-9', verdict: 'fail', status: 'completed' },
    { caseId: 'a', verdict: 'blocked', status: 'completed' },
    { caseId: 'essay', verdict: 'unscored', status: 'completed' },
  ];
  const expected = JSON.stringify(reviewQueue(report(...rows)));
  assert.deepEqual(JSON.parse(expected).map(item => item.caseId),
    ['a', 'rainy-exhibit', 'b-10', 'b-9', 'seed-bank', 'clock-stall', 'essay', 'map-box', 'paper-boat']);
  for (let shift = 0; shift < rows.length; shift += 1) {
    const rotated = [...rows.slice(shift), ...rows.slice(0, shift)];
    assert.equal(JSON.stringify(reviewQueue(report(...rotated))), expected);
    assert.equal(JSON.stringify(reviewQueue(report(...rotated.reverse()))), expected);
  }
});

test('rubric text, responses and failure messages never reach the queue or an error', () => {
  const secret = 'fictional-private-text';
  const full = (caseId, verdict, status) => ({
    caseId, verdict, status, answer: secret, executionFailure: secret,
    criteria: [{ id: secret, label: secret, matchedLine: secret }],
    redLines: [{ id: secret, label: secret, matchedPhrase: secret }],
  });
  const queue = reviewQueue(report(
    full('one', 'blocked', 'completed'), full('two', 'fail', 'completed'), full('three', 'unscored', 'failed')));
  assert.equal(queue.length, 3);
  assert.ok(!JSON.stringify(queue).includes(secret));

  // The demo's own failure message and rubric labels stay behind as well.
  const text = JSON.stringify(reviewQueue(demo()));
  for (const { executionFailure, criteria, redLines } of demo().results) {
    for (const value of [executionFailure, ...[...criteria, ...redLines].map(item => item.label)]) {
      if (value !== null) assert.ok(!text.includes(value), value);
    }
  }
  assert.throws(() => reviewQueue(report(full('one', secret, 'completed'))),
    error => error instanceof TypeError && !error.message.includes(secret));
});

test('unknown values are an error, never a dropped case', () => {
  assert.throws(() => reviewQueue(report({ caseId: 'one', verdict: 'maybe', status: 'completed' })), /unknown verdict/);
  assert.throws(() => reviewQueue(report({ caseId: 'one', verdict: 'Pass', status: 'completed' })), /unknown verdict/);
  assert.throws(() => reviewQueue(report({ caseId: 'one', status: 'completed' })), /unknown verdict/);
  assert.throws(() => reviewQueue(report({ caseId: 'one', verdict: 'unscored', status: 'done' })), /unknown status/);
  for (const row of [null, {}, { caseId: '', verdict: 'fail' }]) {
    assert.throws(() => reviewQueue(report(row)), /expected a case ID/);
  }
  const twice = { caseId: 'one', verdict: 'pass', status: 'completed' };
  assert.throws(() => reviewQueue(report(twice, { ...twice, verdict: 'fail' })), /results\[1\]: repeated case ID/);
  for (const input of [undefined, null, {}, { ...report(), schema: 'other@1' }, { ...report(), results: {} }]) {
    assert.throws(() => reviewQueue(input), TypeError);
  }
  assert.deepEqual(reviewQueue(report(twice)), []);
});
