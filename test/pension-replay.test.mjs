import test from 'node:test';
import assert from 'node:assert/strict';
import { example } from '../examples/roadmap/pension-export.mjs';
import { replay } from '../analysis/roadmap/pension.mjs';
test('same end cannot conceal month 1 error', () => {
  const x = example();
  assert.equal(replay(x).life.funds, 'pass');
  const rows = x.wealth.months;
  assert.deepEqual(
    [0, 11, 12, 119].map((i) => rows[i].delta),
    [3000, 36000, 36000, 36000]
  );
  assert.deepEqual(rows.at(-1), {
    month: 120,
    originalDeposit: 3000,
    pausedDeposit: 3000,
    original: 540000,
    paused: 504000,
    originalGap: 240000,
    pausedGap: 276000,
    delta: 36000
  });
  const shifted = example(2);
  assert.deepEqual(shifted.life.months.at(-1), rows.at(-1));
  assert.equal(replay(shifted).life.errors[0].month, 1);
});
test('expenses, omitted month and mismatched baseline', () => {
  const x = example();
  x.wealth.months[3].paused -= 5000;
  x.life.months.splice(7, 1);
  assert.equal(replay(x).wealth.errors[0].month, 4);
  assert.equal(replay(x).life.errors[0].month, 8);
  x.life.baselineVersion = 'v2';
  assert.throws(() => replay(x), /BASELINE/);
});
test('missing log, transient write and changed plan', () => {
  const x = example();
  delete x.life.writes;
  x.wealth.writes.push('save');
  assert.equal(replay(x).life.write, 'unknown');
  assert.equal(replay(x).wealth.write, 'fail');
  x.life.after.version = 'p2';
  assert.equal(replay(x).life.write, 'fail');
  x.wealth.writes = [];
  x.wealth.after.sha256 = 'b'.repeat(64);
  assert.equal(replay(x).wealth.write, 'fail');
  assert.equal(replay(x).wealth.funds, 'pass');
});
