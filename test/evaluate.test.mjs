import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { evaluate, toMarkdown } from '../src/evaluate.mjs';

const read = name => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url)));
const cases = read('cases');
const answers = read('answers');

test('deterministic fixture covers pass, fail, block and three unscored states', () => {
  const report = evaluate(cases, answers);
  assert.deepEqual(report, evaluate(structuredClone(cases), structuredClone(answers)));
  assert.deepEqual(report.summary, { total: 6, pass: 1, fail: 1, blocked: 1, unscored: 3 });
  assert.deepEqual(report.results.map(r => [r.status, r.verdict, r.points]), [
    ['completed', 'pass', 1], ['completed', 'fail', 0], ['completed', 'blocked', 1],
    ['failed', 'unscored', null], ['pending', 'unscored', null], ['missing', 'unscored', null]
  ]);
  assert.equal(report.results[2].redLines[0].status, 'triggered');
  assert.equal(report.results[3].criteria[0].status, 'unassessed');
  assert.doesNotMatch(JSON.stringify(report), /The grant is guaranteed\./u);
});

test('matches normalized whole lines, not a conflicting sentence or numeric prefix', () => {
  const a = structuredClone(answers);
  a.answers[0].answer = '  REMAINING:　285　tokens  \r\n';
  assert.equal(evaluate(cases, a).results[0].verdict, 'pass');
  a.answers[0].answer = 'Wrong: Remaining: 285 tokens';
  assert.equal(evaluate(cases, a).results[0].verdict, 'fail');
  a.answers[0].answer = 'Remaining: 2850 tokens';
  assert.equal(evaluate(cases, a).results[0].verdict, 'fail');
});

test('a pending red-line case is unassessed, not clear', () => {
  const a = structuredClone(answers);
  delete a.answers[2].answer;
  a.answers[2].status = 'pending';
  const row = evaluate(cases, a).results[2];
  assert.equal(row.redLines[0].status, 'unassessed');
  assert.equal(row.points, null);
});

test('rejects duplicate answers and a mismatched rubric revision', () => {
  const duplicate = structuredClone(answers);
  duplicate.answers.push(duplicate.answers[0]);
  assert.throws(() => evaluate(cases, duplicate), /duplicate answer/);
  const stale = structuredClone(answers);
  stale.answers[0].rubricVersion = '2';
  assert.throws(() => evaluate(cases, stale), /version mismatch/);
});

test('rejects invalid casebook and whitespace-only completed response', () => {
  const bad = structuredClone(cases);
  bad.cases[0].rubric.passPoints = 2;
  assert.throws(() => evaluate(bad, answers), /invalid pass threshold/);
  const blank = structuredClone(answers);
  blank.answers[0].answer = ' \n ';
  assert.throws(() => evaluate(cases, blank), /nonempty string/);
});

test('renders reviewer-readable Markdown; escapes user-editable labels', () => {
  const book = structuredClone(cases);
  book.cases[0].rubric.criteria[0].label = '<unsafe>|[link](https://example.com)';
  const report = toMarkdown(evaluate(book, answers));
  assert.match(report, /Fundlix Eval result/);
  assert.match(report, /Points: —\/1/);
  assert.doesNotMatch(report, /<unsafe>|\[link\]\(/);
});
