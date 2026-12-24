import test from 'node:test';
import assert from 'node:assert/strict';
import { promptReferences } from '../examples/contrib/prompt-reference-lint.mjs';
import { evaluate } from '../src/evaluate.mjs';

// Fictional public data. Each criterion is given as [id, ...accepted lines].
const kase = (id, prompt, ...criteria) => ({
  id, version: '1', prompt,
  rubric: { version: '1', passPoints: 1, redLines: [],
    criteria: criteria.map(([criterionId, ...acceptedLines]) => ({ id: criterionId, label: criterionId, points: 1, acceptedLines })) },
});
const book = (...cases) => ({ schema: 'fundlix-eval-cases@1', cases });

test('warns once when a full prompt line equals an accepted line', () => {
  const prompt = 'How many marbles are in the jar?\r\n  Total:  ２９ MARBLES \r\nTotal: 29 marbles';
  const casebook = book(kase('jar', prompt, ['total', '29 marbles', 'Total: 29 marbles']));
  const before = structuredClone(casebook);
  assert.deepEqual(promptReferences(casebook), [{ caseId: 'jar', criterionId: 'total' }]);
  assert.deepEqual(casebook, before, 'the casebook is only read');

  // The warning is true of the real scorer: a reply that only copies the prompt earns the point.
  const [row] = evaluate(casebook, { schema: 'fundlix-eval-answers@1', answers: [
    { caseId: 'jar', caseVersion: '1', rubricVersion: '1', status: 'completed', answer: prompt.split('\r\n')[1] },
  ] }).results;
  assert.equal(row.points, 1);
});

test('a format hint, a numeric substring and a longer line do not warn', () => {
  assert.deepEqual(promptReferences(book(
    kase('hint', 'Return a line like Total: <number> marbles', ['total', 'Total: 29 marbles']),
    kase('number', 'A jar holds 290 marbles.\nAnother holds 29 marbles.', ['total', '29']),
    kase('longer', 'Reply with Total: 29 marbles if you agree.', ['total', 'Total: 29 marbles']),
  )), []);
});

test("an accepted line in another case's prompt does not warn", () => {
  assert.deepEqual(promptReferences(book(
    kase('jar', 'Count the marbles.', ['total', 'Total: 29 marbles']),
    kase('box', 'Total: 29 marbles', ['colour', 'Colour: green']),
  )), []);
});

test('warnings follow casebook order and hold only the two IDs', () => {
  const casebook = book(
    kase('zebra', 'line-marker\nother-marker', ['second', 'LINE-MARKER'], ['quiet', 'no match'], ['first', 'Other-Marker']),
    kase('apple', 'line-marker', ['only', 'line-marker']),
  );
  const warnings = promptReferences(casebook);
  assert.deepEqual(warnings, [
    { caseId: 'zebra', criterionId: 'second' },
    { caseId: 'zebra', criterionId: 'first' },
    { caseId: 'apple', criterionId: 'only' },
  ]);
  assert.doesNotMatch(JSON.stringify(warnings), /marker/iu);
});

test('an invalid casebook throws instead of reporting nothing', () => {
  assert.throws(() => promptReferences({ schema: 'fundlix-eval-cases@1', cases: [] }));
  assert.throws(() => promptReferences({ schema: 'fundlix-eval-result@1', results: [] }));
});
