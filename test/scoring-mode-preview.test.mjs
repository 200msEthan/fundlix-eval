import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { evaluate } from '../src/evaluate.mjs';
import { previewScoringModes } from '../examples/scoring-mode-preview/preview.mjs';

const file = name => fileURLToPath(new URL(`../examples/scoring-mode-preview/${name}`, import.meta.url));
const example = JSON.parse(await readFile(file('cases.json'), 'utf8'));
const run = (...args) => spawnSync(process.execPath, [file('preview.mjs'), ...args], { encoding: 'utf8' });

test('the four declarations are told apart and counted', () => {
  const book = structuredClone(example);
  const row = (caseId, declaredMode, effectiveMode, ruleScore, semanticReview, redLines) =>
    ({ caseId, declaredMode, effectiveMode, ruleScore, semanticReview, redLines });
  assert.deepEqual(previewScoringModes(book), {
    summary: { total: 4, byEffectiveMode: { offline: 2, llm: 1, both: 1 }, undeclared: 1, withoutRuleScore: 1 },
    cases: [
      row('kite-count', null, 'offline', true, false, false),
      row('lamp-hours', 'offline', 'offline', true, false, true),
      row('pond-story', 'llm', 'llm', false, true, true),
      row('bakery-note', 'both', 'both', true, true, false),
    ],
  });
  assert.deepEqual(book, example, 'the casebook is only read');
});

test('ruleScore agrees with the evaluator, also for an LLM-only case that has criteria', () => {
  const book = structuredClone(example);
  const scored = structuredClone(book.cases[3]);
  scored.id = 'llm-with-criteria';
  scored.rubric.review.mode = 'llm';
  book.cases.push(scored);
  const report = evaluate(book, { schema: 'fundlix-eval-answers@1', answers: book.cases.map(c =>
    ({ caseId: c.id, caseVersion: c.version, rubricVersion: c.rubric.version, status: 'completed', answer: 'x' })) });
  assert.deepEqual(previewScoringModes(book).cases.map(c => c.ruleScore), report.results.map(r => r.points !== null));
  assert.equal(previewScoringModes(book).cases.at(-1).ruleScore, true);
});

test('invalid declarations are rejected by the existing validation', () => {
  const broken = change => {
    const book = structuredClone(example);
    change(book.cases);
    return () => previewScoringModes(book);
  };
  assert.throws(broken(cases => { cases[1].rubric.review.mode = 'human'; }), /lamp-hours: invalid review mode/);
  assert.throws(broken(cases => { delete cases[2].rubric.review; }), /pond-story criteria/);
  assert.throws(broken(cases => { cases[2].rubric.review.mode = 'both'; }), /pond-story criteria/);
  assert.throws(broken(cases => { delete cases[3].rubric.review.criterion; }), /bakery-note review/);
});

test('the command prints the same bytes each time, without any casebook text', () => {
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(first.stdout, run(file('cases.json')).stdout);
  assert.deepEqual(JSON.parse(first.stdout), previewScoringModes(example));
  for (const { prompt, rubric } of example.cases) {
    for (const text of [prompt, rubric.review?.criterion, ...rubric.criteria.flatMap(c => [c.label, ...c.acceptedLines]),
      ...rubric.redLines.flatMap(r => [r.label, r.forbiddenPhrase])]) {
      if (text) assert.ok(!first.stdout.includes(text), text);
    }
  }
});

test('the command exits with code 2 for a file that is not a casebook', () => {
  const result = run(fileURLToPath(new URL('../examples/answers.json', import.meta.url)));
  assert.equal(result.status, 2);
  assert.equal(result.stdout, '');
  assert.match(result.stderr, /casebook/);
});
