import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coverage } from '../examples/contrib/coverage.mjs';
import { evaluate } from '../src/evaluate.mjs';

const script = fileURLToPath(new URL('../examples/contrib/coverage.mjs', import.meta.url));

// Fictional public data. The report comes from the real evaluator, so the field names cannot drift.
const ids = ['kite-pass', 'kite-fail', 'kite-blocked', 'kite-pending', 'kite-failed', 'kite-missing'];
const cases = { schema: 'fundlix-eval-cases@1', cases: ids.map(id => ({
  id, version: '1', prompt: `PROMPT-MARKER ${id}`,
  rubric: { version: '1', passPoints: 1,
    criteria: [{ id: 'colour', label: 'Kite colour', points: 1, acceptedLines: ['Kite: red'] }],
    redLines: [{ id: 'promise', label: 'Promise', forbiddenPhrase: 'guaranteed wind' }] },
})) };
const reply = (caseId, rest) => ({ caseId, caseVersion: '1', rubricVersion: '1', ...rest });
const report = () => evaluate(cases, { schema: 'fundlix-eval-answers@1', answers: [
  reply('kite-pass', { status: 'completed', answer: 'Kite: red' }),
  reply('kite-fail', { status: 'completed', answer: 'ANSWER-MARKER' }),
  reply('kite-blocked', { status: 'completed', answer: 'Kite: red\nguaranteed wind' }),
  reply('kite-pending', { status: 'pending' }),
  reply('kite-failed', { status: 'failed', reason: 'FAILURE-MARKER' }),
] });
const expected = { total: 6, completed: 3, pending: 1, failed: 1, missing: 1 };

function run(content) {
  const dir = mkdtempSync(join(tmpdir(), 'contrib-coverage-'));
  try {
    const file = join(dir, 'result.json');
    writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content));
    const result = spawnSync(process.execPath, [script, file], { cwd: dir, encoding: 'utf8' });
    assert.deepEqual(readdirSync(dir), ['result.json'], 'nothing is written to disk');
    return result;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('counts execution states independently of the verdict', () => {
  const input = report();
  assert.deepEqual(input.results.map(row => row.verdict),
    ['pass', 'fail', 'blocked', 'unscored', 'unscored', 'unscored']);
  assert.deepEqual(coverage(input), expected);
});

test('null points do not change the counts', () => {
  const input = report();
  for (const row of input.results) row.points = null;
  assert.deepEqual(coverage(input), expected);
});

test('CLI prints exactly one JSON line and no case content', () => {
  const { status, stdout, stderr } = run(report());
  assert.equal(status, 0);
  assert.equal(stdout, JSON.stringify(expected) + '\n');
  assert.equal(stderr, '');
});

test('CLI rejects bad rows without a result line or an echo', () => {
  const unknown = report();
  unknown.results[4].status = 'STATUS-MARKER';
  const duplicate = report();
  duplicate.results[5].caseId = duplicate.results[0].caseId;
  for (const [input, message] of [
    [unknown, 'coverage: row 5: unknown execution status\n'],
    [duplicate, 'coverage: row 6: duplicate case ID\n'],
  ]) {
    const { status, stdout, stderr } = run(input);
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.equal(stderr, message);
  }
});

test('CLI rejects unreadable input and wrong usage', () => {
  for (const input of ['{"SECRET-MARKER', { schema: 'fundlix-eval-cases@1', results: [] },
    { schema: 'fundlix-eval-result@1', results: [null] }, null]) {
    const { status, stdout, stderr } = run(input);
    assert.equal(status, 1);
    assert.equal(stdout, '');
    assert.match(stderr, /^coverage: [^\n]+\n$/u);
    assert.doesNotMatch(stderr, /MARKER/u);
  }
  const { status, stdout } = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(status, 1);
  assert.equal(stdout, '');
});
