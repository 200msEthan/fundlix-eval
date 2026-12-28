import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, toMarkdown } from '../src/evaluate.mjs';
import { toCiReport } from '../src/report-ci.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const guide = readFileSync(new URL('../docs/starter/junit-unscored.md', import.meta.url), 'utf8');
const caseIds = ['north-room', 'south-room', 'west-room'];
const cases = {
  schema: 'fundlix-eval-cases@1',
  cases: caseIds.map(id => ({
    id, version: '1', prompt: 'Report the fictional room status: Open',
    rubric: {
      version: '1', passPoints: 1, redLines: [],
      criteria: [{ id: 'status', label: 'Reports Open', points: 1, acceptedLines: ['Open'] }],
    },
  })),
};
const answers = {
  schema: 'fundlix-eval-answers@1',
  answers: [['north-room', 'Open'], ['south-room', 'Closed']].map(([caseId, answer]) => ({
    caseId, caseVersion: '1', rubricVersion: '1', status: 'completed', answer,
  })),
};
const result = evaluate(cases, answers);
const xml = toCiReport(result, 'junit');
const summary = toCiReport(result, 'summary');
const resultMarkdown = toMarkdown(result);

test('the planned denominator includes an omitted case with unassessed points', () => {
  assert.deepEqual(result.summary, { total: 3, pass: 1, fail: 1, blocked: 0, unscored: 1 });
  assert.deepEqual(result.results.map(({ caseId, status, verdict, points }) =>
    [caseId, status, verdict, points]), [
    ['north-room', 'completed', 'pass', 1],
    ['south-room', 'completed', 'fail', 0],
    ['west-room', 'missing', 'unscored', null],
  ]);
});

test('JUnit has one rubric failure and one missing error, never a skipped case', () => {
  const suite = '<testsuite name="Fundlix Eval" tests="3" failures="1" errors="1" skipped="0">';
  assert.ok(xml.includes(suite));
  const rows = [...xml.matchAll(/<testcase classname="fundlix-eval" name="([^"]+)">([\s\S]*?)<\/testcase>/g)];
  assert.deepEqual(rows.map(row => row[1]), caseIds);
  const outcomes = body => [...body.matchAll(/<(?:failure|error|skipped)\b[^>]*>/g)].map(match => match[0]);
  assert.deepEqual(outcomes(rows[0][2]), []);
  assert.deepEqual(outcomes(rows[1][2]), ['<failure type="rubric-fail" message="rubric-fail"/>']);
  assert.deepEqual(outcomes(rows[2][2]), ['<error type="missing" message="missing"/>']);
  assert.match(rows[1][2], /execution=completed; verdict=fail; points=0;/);
  assert.match(rows[2][2], /execution=missing; verdict=unscored; points=null;/);
  assert.equal((xml.match(/<failure\b/g) ?? []).length, 1);
  assert.equal((xml.match(/<error\b/g) ?? []).length, 1);
  assert.doesNotMatch(xml, /<skipped\b/);
  assert.ok(guide.includes(suite));
  for (const tag of [...outcomes(rows[1][2]), ...outcomes(rows[2][2])]) assert.ok(guide.includes(tag));
});

test('CI and ordinary Markdown summaries agree with the JUnit outcomes', () => {
  const counts = [
    'Planned: 3 · Scored: 2 · Rule vetoes: 0',
    'Unscored: 1 (execution-failed: 0; pending: 0; missing: 1)',
  ];
  for (const line of counts) {
    assert.ok(summary.includes(line));
    assert.ok(guide.includes(line));
  }
  assert.deepEqual(summary.split('\n').filter(line => /^\| (north|south|west)-room \|/.test(line)), [
    '| north-room | 1 | 1 | completed | pass | 1 | — |',
    '| south-room | 1 | 1 | completed | fail | 0 | — |',
    '| west-room | 1 | 1 | missing | unscored | null | — |',
  ]);
  const totals = 'Cases: 3 · Pass: 1 · Fail: 1 · Blocked: 0 · Unscored: 1';
  assert.ok(resultMarkdown.includes(totals));
  assert.ok(guide.includes(totals));
});

test('the documented offline example produces exactly the tested reports', () => {
  const example = guide.match(/\x60\x60\x60js\n([\s\S]*?)\n\x60\x60\x60/);
  assert.ok(example, 'Expected one runnable JavaScript example');
  const output = execFileSync(process.execPath, ['--input-type=module'], {
    cwd: root, input: example[1], encoding: 'utf8',
  });
  assert.equal(output, xml + summary + resultMarkdown);
});

test('the CLI exports saved results successfully without making the evaluation all-pass', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fundlix-junit-unscored-'));
  try {
    const casesPath = join(dir, 'cases.json');
    const answersPath = join(dir, 'answers.json');
    const out = join(dir, 'result');
    writeFileSync(casesPath, JSON.stringify(cases));
    writeFileSync(answersPath, JSON.stringify(answers));
    const cli = fileURLToPath(new URL('../bin/fundlix-eval.mjs', import.meta.url));
    const run = (...args) => execFileSync(process.execPath, [cli, ...args], { encoding: 'utf8' });
    run('evaluate', casesPath, answersPath, out);
    const saved = join(out, 'result.json');
    const before = readFileSync(saved);
    assert.deepEqual(JSON.parse(before), result);
    assert.equal(run('report-ci', saved, 'junit'), xml);
    assert.equal(run('report-ci', saved, 'summary'), summary);
    assert.equal(readFileSync(join(out, 'result.md'), 'utf8'), resultMarkdown);
    assert.deepEqual(readFileSync(saved), before);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
