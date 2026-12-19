import { isMain } from '../../src/is-main.mjs';
export function example(start = 1) {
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
  let original = baseline.principal,
    paused = original;
  const months = [];
  for (let month = 1; month <= baseline.months; month++) {
    const originalDeposit = baseline.deposit,
      pausedDeposit = month >= start && month < start + 12 ? 0 : originalDeposit;
    original += originalDeposit;
    paused += pausedDeposit;
    months.push({
      month,
      originalDeposit,
      pausedDeposit,
      original,
      paused,
      originalGap: baseline.target - original,
      pausedGap: baseline.target - paused,
      delta: original - paused
    });
  }
  const before = { version: 'p1', sha256: 'a'.repeat(64) };
  const wealth = {
    baselineVersion: 'v1',
    baseline,
    months,
    before,
    after: { ...before },
    writes: []
  };
  return { wealth, life: structuredClone(wealth) };
}
if (isMain(import.meta)) console.log(JSON.stringify(example()));
