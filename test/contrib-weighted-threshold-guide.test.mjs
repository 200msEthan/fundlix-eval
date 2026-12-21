import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/evaluate.mjs';

// Checks docs/starter/weighted-rubric.md against the real L0 scorer. The fictional case lives only here.

const guide = readFileSync(new URL('../docs/starter/weighted-rubric.md', import.meta.url), 'utf8');
const CASE_ID = 'allotment-notice';
const cases = { schema: 'fundlix-eval-cases@1', cases: [{
  id: CASE_ID, version: '1',
  prompt: 'A fictional allotment club asks for its watering day and its tool shed code, one per line.',
  rubric: { version: '1', passPoints: 2, redLines: [], criteria: [
    { id: 'watering-day', label: 'Gives the watering day', points: 2, acceptedLines: ['Watering day: Tuesday'] },
    { id: 'shed-code', label: 'Gives the shed code', points: 1, acceptedLines: ['Shed code: 4417'] },
  ] },
}] };
const binding = { caseId: CASE_ID, caseVersion: '1', rubricVersion: '1' };
const answers = list => ({ schema: 'fundlix-eval-answers@1', answers: list });
const completed = text => answers([{ ...binding, status: 'completed', answer: text }]);
const result = document => evaluate(cases, document).results[0];

test('only the weight-2 line passes with 2/3', () => {
  const row = result(completed('Watering day: Tuesday'));
  assert.equal(row.status, 'completed');
  assert.equal(row.points, 2);
  assert.equal(row.maximum, 3);
  assert.equal(row.passPoints, 2);
  assert.equal(row.verdict, 'pass');
  assert.deepEqual(row.criteria.map(c => [c.id, c.status, c.points]),
    [['watering-day', 'met', 2], ['shed-code', 'not-met', 0]]);
});

test('only the weight-1 line fails with 1/3', () => {
  const row = result(completed('Shed code: 4417'));
  assert.equal(row.points, 1);
  assert.equal(row.maximum, 3);
  assert.equal(row.verdict, 'fail');
});

test('both lines score 3/3', () => {
  const row = result(completed('Watering day: Tuesday\nShed code: 4417'));
  assert.equal(row.points, 3);
  assert.equal(row.verdict, 'pass');
});

test('a completed answer without either line scores 0, not null', () => {
  const row = result(completed('I do not know yet.'));
  assert.equal(row.status, 'completed');
  assert.equal(row.points, 0);
  assert.notEqual(row.points, null);
  assert.equal(row.verdict, 'fail');
  assert.ok(row.criteria.every(c => c.status === 'not-met' && c.points === 0));
});

test('an omitted answer scores null and is unscored, not 0 or fail', () => {
  const report = evaluate(cases, answers([]));
  const row = report.results[0];
  assert.equal(row.status, 'missing');
  assert.equal(row.points, null);
  assert.notEqual(row.points, 0);
  assert.equal(row.verdict, 'unscored');
  assert.ok(row.criteria.every(c => c.status === 'unassessed' && c.points === null));
  assert.deepEqual(report.summary, { total: 1, pass: 0, fail: 0, blocked: 0, unscored: 1 });
});

test('the guide states every result the scorer gives', () => {
  for (const row of [
    '| Only the weight-2 line: `Watering day: Tuesday` | `completed` | **2**/3 | `pass` (2 ≥ 2) |',
    '| Only the weight-1 line: `Shed code: 4417` | `completed` | **1**/3 | `fail` (1 < 2) |',
    '| A completed answer with neither line: `I do not know yet.` | `completed` | **0**/3 | `fail` |',
    '| No answer for the case at all (omitted from the answer file) | `missing` | **null** | `unscored` |',
  ]) assert.ok(guide.includes(row), row);
  assert.ok(guide.includes('## 0 and null are different'));
  assert.match(guide, /\*\*0\*\* means \*assessed and worth nothing\*/);
  assert.match(guide, /\*\*null\*\* means \*not assessed\*/);
  assert.match(guide, /Do not turn null into 0/);
});

test('the guide example uses the same fictional case as this test', () => {
  for (const text of ["passPoints: 2", "points: 2, acceptedLines: ['Watering day: Tuesday']",
    "points: 1, acceptedLines: ['Shed code: 4417']", `id: '${CASE_ID}'`]) assert.ok(guide.includes(text), text);
});
