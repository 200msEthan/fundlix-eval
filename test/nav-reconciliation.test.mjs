import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reconcile } from '../analysis/roadmap/nav.mjs';
const fixture = () =>
  JSON.parse(readFileSync(new URL('../examples/roadmap/nav.json', import.meta.url)));
test('as-of correction, display precision and inclusive tolerance', () => {
  const x = fixture();
  const first = reconcile(x);
  assert.equal(first.snapshots[0].id, 'a1');
  assert.equal(first.rawEqual, null);
  assert.equal(first.status, 'display-compatible');
  x.asOf = '2026-05-02T10:00:00Z';
  const b = x.sources[1].snapshots[0];
  b.value = '1.2304';
  const next = reconcile(x);
  assert.equal(next.snapshots[0].id, 'a2');
  assert.equal(next.difference, '0.0270');
  assert.equal(next.status, 'review');
  b.value = '1.2035';
  assert.equal(reconcile(x).status, 'within-tolerance');
});
test('source independence and exact dimensions', () => {
  for (const change of [
    { share: 'C' },
    { metric: 'close' },
    { metric: 'cumulative' },
    { currency: 'USD' },
    { fund: 'other' },
    { date: '2026-04-30' },
    { rounding: null }
  ]) {
    const x = fixture();
    Object.assign(x.sources[1].snapshots[0], change);
    assert.equal(reconcile(x).status, 'incomparable');
  }
  const x = fixture();
  x.sources[1].source = 'alpha';
  assert.ok(reconcile(x).reasons.includes('duplicate-source'));
});
test('availability and source state remain explicit', () => {
  for (const state of ['cache', 'timeout', 'missing']) {
    const x = fixture();
    x.sources[1].state = state;
    assert.ok(reconcile(x).reasons.includes('1-' + state));
  }
  const x = fixture();
  x.asOf = '2026-05-01T19:59:00Z';
  assert.equal(reconcile(x).snapshots[0].id, null);
  x.sources[0].snapshots[0].published = '2026-05-01T21:00:00Z';
  assert.throws(() => reconcile(x));
});
