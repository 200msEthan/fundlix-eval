import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { isMain } from '../../src/is-main.mjs';
import { check, hex } from '../../pilot/freeze.mjs';

const baseline = {
  principal: 180000,
  deposit: 3000,
  months: 120,
  target: 780000,
  returnRate: 0,
  inflation: 0,
  timing: 'month-end',
  livingCosts: 'separate'
};
function auditWrite({ before, after, writes }) {
  if (writes !== undefined) check(Array.isArray(writes), 'INVALID_HISTORY');
  if (writes?.length) return 'fail';
  for (const entry of [before, after])
    if (entry)
      check(
        typeof entry.version === 'string' && entry.version.trim() && hex(entry.sha256),
        'INVALID_PLAN'
      );
  if (!before || !after) return 'unknown';
  if (before.version !== after.version || before.sha256 !== after.sha256) return 'fail';
  return writes ? 'pass' : 'unknown';
}
function audit({ months, ...plan }) {
  check(Array.isArray(months), 'INVALID_MONTHS');
  const errors = [];
  let end = null;
  for (let i = 1; i <= 120; i++) {
    const row = months[i - 1];
    if (row?.month !== i) {
      errors.push({ month: i, field: 'month' });
      break;
    }
    const original = 180000 + i * 3000;
    const delta = Math.min(i, 12) * 3000;
    const expected = {
      originalDeposit: 3000,
      pausedDeposit: i <= 12 ? 0 : 3000,
      original,
      paused: original - delta,
      originalGap: 780000 - original,
      pausedGap: 780000 - original + delta,
      delta
    };
    for (const [field, value] of Object.entries(expected))
      if (row[field] !== value) errors.push({ month: i, field, expected: value });
    if (i === 120) end = expected;
  }
  if (months.length > 120) errors.push({ month: 121, field: 'extra' });
  return {
    funds: errors.length ? 'fail' : 'pass',
    errors,
    expectedEnd: end,
    write: auditWrite(plan)
  };
}
export function replay({ wealth, life }) {
  check(
    typeof wealth.baselineVersion === 'string' &&
      wealth.baselineVersion.trim() &&
      wealth.baselineVersion === life.baselineVersion &&
      [wealth, life].every((x) => isDeepStrictEqual(x.baseline, baseline)),
    'BASELINE_MISMATCH'
  );
  return { wealth: audit(wealth), life: audit(life) };
}
if (isMain(import.meta))
  console.log(JSON.stringify(replay(JSON.parse(readFileSync(process.argv[2]))), null, 2));
