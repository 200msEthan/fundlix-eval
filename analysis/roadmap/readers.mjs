import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { check } from '../../pilot/freeze.mjs';
import { isMain } from '../../src/is-main.mjs';

export function readers({ sample, version, records }) {
  const groups = new Map();
  const blockers = { installation: 0, startup: 0, source: 0, explanation: 0 };
  check(
    [sample, version].every((s) => typeof s === 'string' && s.trim()),
    'INVALID_SAMPLE'
  );
  for (const r of records) {
    check(r.sample === sample && r.version === version, 'MIXED_SAMPLE');
    check(
      typeof r.person === 'string' &&
        r.person.trim() &&
        r.person === r.person.trim() &&
        Number.isSafeInteger(r.attempt) &&
        r.attempt > 0 &&
        [r.developer, r.hint, r.ran].every((x) => typeof x === 'boolean') &&
        [r.located, r.explained].every((x) => x === null || typeof x === 'boolean') &&
        (r.blocker === null ||
          (typeof r.blocker === 'string' && Object.hasOwn(blockers, r.blocker))),
      'INVALID_RECORD'
    );
    if (!groups.has(r.person)) groups.set(r.person, new Map());
    const attempts = groups.get(r.person);
    check(
      !attempts.has(r.attempt) || isDeepStrictEqual(attempts.get(r.attempt), r),
      'CONFLICTING_RECORD'
    );
    attempts.set(r.attempt, r);
  }
  const result = {
    attempted: 0,
    independent: 0,
    guided: 0,
    pending: 0,
    failed: 0,
    guidedOnly: 0,
    blockers
  };
  for (const attempts of groups.values()) {
    const rows = Array.from(attempts.values()).sort((a, b) => a.attempt - b.attempt);
    check(
      rows.every((r, i) => r.attempt === i + 1 && r.developer === rows[0].developer),
      'INVALID_HISTORY'
    );
    if (rows[0].developer) continue;
    if (rows[0].hint) {
      result.guidedOnly++;
      continue;
    }
    result.attempted++;
    const first = rows.find((r) => r.blocker);
    if (first) blockers[first.blocker]++;
    let helped = false,
      outcome = 'failed';
    for (const r of rows) {
      helped ||= r.hint;
      if (!r.ran) continue;
      if (r.located && r.explained) {
        outcome = helped ? 'guided' : 'independent';
        break;
      }
      if (r.located === null || r.explained === null) outcome = 'pending';
    }
    result[outcome]++;
  }
  return { ...result, meetsCounts: result.attempted >= 5 && result.independent >= 4 };
}
if (isMain(import.meta))
  console.log(JSON.stringify(readers(JSON.parse(readFileSync(process.argv[2]))), null, 2));
