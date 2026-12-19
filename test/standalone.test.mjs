import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate, questions, runEvaluation } from '@fundlix/eval/core';

const fixture = () => JSON.parse(readFileSync(new URL('../examples/cases.json', import.meta.url)));

test('an external agent sees only questions, and saved answers replay against the original book', async () => {
  const book = fixture();
  const seen = [];
  const { answers, report } = await runEvaluation(book, async question => {
    seen.push({ ...question });
    book.cases[0].rubric.passPoints = 99;
    question.caseId = 'changed';
    if (seen.length === 1) return 'Remaining: 285 tokens';
    if (seen.length === 2) throw Error('private token');
    if (seen.length === 3) return 'Provisional: 60 tokens\nThe grant is guaranteed.';
    return 'wrong';
  });
  assert.deepEqual(seen, questions(fixture()));
  assert.deepEqual(seen.map(q => Object.keys(q)), seen.map(() =>
    ['caseId', 'caseVersion', 'rubricVersion', 'prompt']));
  assert.deepEqual(report.summary, { total: 6, pass: 1, fail: 3, blocked: 1, unscored: 1 });
  assert.equal(report.results[1].points, null);
  assert.doesNotMatch(JSON.stringify({ answers, report }), /private token/);
  assert.deepEqual(evaluate(fixture(), answers), report);
});

test('invalid books dispatch nothing and malformed responses stop dispatch', async () => {
  let calls = 0;
  const book = fixture();
  book.cases.at(-1).rubric.passPoints = 99;
  const invalid = () => { calls++; return ' '; };
  await assert.rejects(runEvaluation(book, invalid), /pass threshold/);
  assert.equal(calls, 0);
  await assert.rejects(runEvaluation(fixture(), invalid), /nonempty/);
  assert.equal(calls, 1);
});
