import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

test('the command refuses the raw files that the formal CLI refuses', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'scoring-mode-preview-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const raw = await readFile(file('cases.json'), 'utf8');
  const cli = fileURLToPath(new URL('../src/cli.mjs', import.meta.url));
  const answers = fileURLToPath(new URL('../examples/answers.json', import.meta.url));
  const refused = async (name, text, message) => {
    const path = join(dir, name);
    await writeFile(path, text);
    JSON.parse(text); // the plain parser accepts it, so only the strict reader can refuse it
    const formal = spawnSync(process.execPath, [cli, path, answers, join(dir, 'out')], { encoding: 'utf8' });
    assert.equal(run(path).status, 2, name);
    assert.equal(formal.status, 1, name);
    for (const result of [run(path), formal]) {
      assert.equal(result.stdout, '');
      assert.match(result.stderr, message);
    }
  };
  // Without the check, the last key would win and the first one would be lost without a word.
  const twice = raw.replace('"mode": "offline"', '"mode": "llm", "mode": "offline"');
  assert.notEqual(twice, raw);
  await refused('duplicate-key.json', twice, /JSON_INPUT_DUPLICATE_KEY/);
  await refused('too-large.json', raw + ' '.repeat(2 * 1024 * 1024), /JSON_INPUT_NOT_BOUNDED_FILE/);
});
