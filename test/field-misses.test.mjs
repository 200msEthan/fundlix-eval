import test from 'node:test';
import assert from 'node:assert/strict';
import { demo } from '../pilot/cli.mjs';
import { hash } from '../pilot/freeze.mjs';
import { grade } from '../pilot/report.mjs';
import { diagnose, equation } from '../analysis/field-misses.mjs';

test('count only the literal frozen formula with the expected right-hand side', () => {
  const check = (basis) => equation(12, '55 GBPm | ' + basis + ' | A+B。');
  assert.equal(check('71-16=55 GBPm'), 'withUnit');
  assert.equal(check('71-16=55'), 'numberOnly');
  for (const x of [
    '71-16',
    '71-16=55 USDm',
    '71-16=-55',
    '16-71=55',
    '71-16=55.0',
    '71-16=55=55',
    '71-16=55\nextra',
    '71-16 = 55',
    '71-16=55 | extra'
  ])
    assert.equal(check(x), 'other');
  assert.equal(equation(16, '-4 EURm | 82-86=-4 EURm | A+B'), 'withUnit');
  assert.equal(equation(17, '6% | 40*15/100=6% | A+B'), 'withUnit');
  assert.equal(equation(0, '107 USDm | FY2025=107 USDm | A'), 'other');
});

test('separate basis-only cases from other failures and preserve historical grades', () => {
  const [plan, evidence] = demo('single');
  const change = (id, answer) => {
    const a = evidence.attempts.find((x) => x.caseId === id);
    a.answer = answer;
    a.answerSha256 = hash(answer);
  };
  change('net-debt', '55 GBPm | 71-16=55 | A+B');
  change('exposure', '6% | 40*15/100=6% | A+B');
  change('current-ratio', '200% | 54/27=2 | A+B');
  change('amendment', '-4 EURm | 82-86=4 EURm | A+B');
  const before = grade(plan, evidence).report;
  const { report, counts } = diagnose(plan, evidence);
  assert.deepEqual(report, before);
  assert.equal(
    Object.values(counts.categories).reduce((a, b) => a + b, 0),
    30
  );
  assert.equal(counts.categories.unscored, 3);
  assert.equal(counts.categories.pass, before.summary.passed);
  assert.deepEqual(counts.equations.basisOnly, { numberOnly: 1, withUnit: 1, other: 1 });
  assert.equal(counts.equations.otherFailure.numberOnly, 1);
  assert.doesNotMatch(JSON.stringify(counts), /GBPm|A\+B|runId|answer|caseId/);
  evidence.attempts[0].answer = 'changed';
  assert.throws(() => diagnose(plan, evidence), /ANSWER_BINDING/);
});
