import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { readers } from '../analysis/roadmap/readers.mjs';
const fixture = () =>
  JSON.parse(readFileSync(new URL('../examples/roadmap/readers.json', import.meta.url)));
test('exclude developers, preserve first blockers and deduplicate imports', () => {
  const x = fixture();
  x.records.push(...x.records);
  x.records.reverse();
  assert.deepEqual(readers(x), {
    attempted: 5,
    independent: 3,
    guided: 2,
    failed: 0,
    guidedOnly: 0,
    pending: 0,
    meetsCounts: false,
    blockers: { installation: 1, startup: 1, source: 0, explanation: 0 }
  });
});
test('four independent successes, missing evidence and privacy', () => {
  const x = fixture();
  x.records[6].hint = false;
  x.records[6].comment = 'private';
  assert.equal(readers(x).meetsCounts, true);
  assert.doesNotMatch(JSON.stringify(readers(x)), /private|p6/);
  x.records[6].explained = null;
  assert.equal(readers(x).pending, 1);
  assert.equal(readers(x).meetsCounts, false);
});
test('hints persist, no mixing or missing attempts', () => {
  const x = fixture();
  x.records.push({ ...x.records[6], hint: false, attempt: 3 });
  assert.equal(readers(x).guided, 2);
  for (const change of [
    { sample: 'other' },
    { version: 'v2' },
    { attempt: 4 },
    { developer: true }
  ]) {
    const y = fixture();
    Object.assign(y.records[6], change);
    assert.throws(() => readers(y));
  }
});
