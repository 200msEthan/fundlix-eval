import test from 'node:test';
import assert from 'node:assert/strict';
import { rubricOverlaps } from '../examples/contrib/rubric-overlap-lint.mjs';
import { evaluate } from '../src/evaluate.mjs';

// Fictional public data. Each criterion is given as [id, ...accepted lines].
const kase = (id, ...criteria) => ({
  id, version: '1', prompt: `Fictional question ${id}`,
  rubric: { version: '1', passPoints: 1, redLines: [],
    criteria: criteria.map(([criterionId, ...acceptedLines]) => ({ id: criterionId, label: criterionId, points: 1, acceptedLines })) },
});
const book = (...cases) => ({ schema: 'fundlix-eval-cases@1', cases });

test('warns once when two criteria accept the same normalized line', () => {
  const casebook = book(kase('kite', ['class', 'A   SHARE'], ['listing', 'Ａ share']));
  const before = structuredClone(casebook);
  assert.deepEqual(rubricOverlaps(casebook), [{ caseId: 'kite', criterionIds: ['class', 'listing'] }]);
  assert.deepEqual(casebook, before, 'the casebook is only read');

  // The warning is true of the real scorer: one reply line earns both criteria.
  const [row] = evaluate(casebook, { schema: 'fundlix-eval-answers@1', answers: [
    { caseId: 'kite', caseVersion: '1', rubricVersion: '1', status: 'completed', answer: 'a share' },
  ] }).results;
  assert.equal(row.points, 2);
});

test('several shared lines still give one warning per pair', () => {
  assert.deepEqual(
    rubricOverlaps(book(kase('kite', ['class', 'red', 'blue'], ['listing', 'BLUE', 'Red', 'green']))),
    [{ caseId: 'kite', criterionIds: ['class', 'listing'] }],
  );
});

test('equal lines in different cases and different lines in one case do not warn', () => {
  assert.deepEqual(rubricOverlaps(book(
    kase('kite', ['class', 'A share'], ['listing', 'A shares']),
    kase('drum', ['class', 'A share'], ['listing', 'Class: A share']),
  )), []);
});

test('three overlapping criteria give unique pairs in casebook order, without the reference text', () => {
  const casebook = book(
    kase('zebra', ['third', 'LINE-MARKER'], ['first', 'line-marker'], ['second', ' Line-Marker ']),
    kase('apple', ['only', 'line-marker']),
  );
  const warnings = rubricOverlaps(casebook);
  assert.deepEqual(warnings, [
    { caseId: 'zebra', criterionIds: ['third', 'first'] },
    { caseId: 'zebra', criterionIds: ['third', 'second'] },
    { caseId: 'zebra', criterionIds: ['first', 'second'] },
  ]);
  assert.deepEqual(rubricOverlaps(casebook), warnings);
  assert.doesNotMatch(JSON.stringify(warnings), /marker/iu);
});

test('an invalid casebook throws instead of reporting no overlap', () => {
  assert.throws(() => rubricOverlaps({ schema: 'fundlix-eval-cases@1', cases: [] }));
  assert.throws(() => rubricOverlaps({ schema: 'fundlix-eval-result@1', results: [] }));
});
