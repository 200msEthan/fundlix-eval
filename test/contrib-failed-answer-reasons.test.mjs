import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runEvaluation } from '@fundlix/eval/core';

const oneCaseBook = {
  schema: 'fundlix-eval-cases@1',
  cases: [
    {
      id: 'lantern-envelope',
      version: '1',
      prompt: 'Reply on one line: Remaining: 285 tokens',
      rubric: {
        version: '1',
        passPoints: 1,
        criteria: [
          {
            id: 'balance',
            label: 'Reports remaining balance',
            points: 1,
            acceptedLines: ['Remaining: 285 tokens'],
          },
        ],
        redLines: [],
      },
    },
  ],
};

test('runEvaluation replaces thrown exception messages with generic reason', async () => {
  const marker = 'FictionalLocalDetail';
  const { answers, report } = await runEvaluation(oneCaseBook, async () => {
    throw new Error(marker);
  });

  assert.equal(answers.answers.length, 1);
  assert.equal(answers.answers[0].status, 'failed');
  assert.equal(answers.answers[0].reason, 'Answer callback failed');
  assert.equal(report.results[0].status, 'failed');
  assert.equal(report.results[0].verdict, 'unscored');
  assert.equal(report.results[0].points, null);
  assert.equal(report.results[0].executionFailure, 'Answer callback failed');
  assert.ok(!JSON.stringify(answers).includes(marker));
  assert.ok(!JSON.stringify(report).includes(marker));
});

test('CLI evaluate retains caller-supplied failed answer reason verbatim in JSON and Markdown', () => {
  const dir = mkdtempSync(join(tmpdir(), 'fundlix-failed-reason-'));
  try {
    const casesPath = join(dir, 'cases.json');
    const answersPath = join(dir, 'answers.json');
    const outPublic = join(dir, 'out-public');
    const outMarker = join(dir, 'out-marker');
    writeFileSync(casesPath, JSON.stringify(oneCaseBook, null, 2));

    const publicReason = 'Local source unavailable';
    writeFileSync(
      answersPath,
      JSON.stringify({
        schema: 'fundlix-eval-answers@1',
        answers: [
          {
            caseId: 'lantern-envelope',
            caseVersion: '1',
            rubricVersion: '1',
            status: 'failed',
            reason: publicReason,
          },
        ],
      }),
    );

    execFileSync(process.execPath, ['bin/fundlix-eval.mjs', 'evaluate', casesPath, answersPath, outPublic]);
    const publicJson = JSON.parse(readFileSync(join(outPublic, 'result.json'), 'utf8'));
    const publicMd = readFileSync(join(outPublic, 'result.md'), 'utf8');
    assert.equal(publicJson.results[0].executionFailure, publicReason);
    assert.equal(publicJson.results[0].points, null);
    assert.ok(publicMd.includes(publicReason));

    const marker = 'FictionalLocalDetail';
    writeFileSync(
      answersPath,
      JSON.stringify({
        schema: 'fundlix-eval-answers@1',
        answers: [
          {
            caseId: 'lantern-envelope',
            caseVersion: '1',
            rubricVersion: '1',
            status: 'failed',
            reason: marker,
          },
        ],
      }),
    );

    execFileSync(process.execPath, ['bin/fundlix-eval.mjs', 'evaluate', casesPath, answersPath, outMarker]);
    const markerJson = JSON.parse(readFileSync(join(outMarker, 'result.json'), 'utf8'));
    const markerMd = readFileSync(join(outMarker, 'result.md'), 'utf8');
    assert.equal(markerJson.results[0].executionFailure, marker);
    assert.ok(markerMd.includes(marker));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
