import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timeline, observe } from '../memory/runtime.mjs';
import { suiteSha256 } from '../memory/compare.mjs';

test('apply corrections before searches, forgetting only the expiring setting', () => {
  assert.deepEqual(
    timeline().map((x) => [x.day, x.operation, x.id]),
    [
      ['2026-01-01', 'save', 'a1'],
      ['2026-01-01', 'save', 'b1'],
      ['2026-02-01', 'revise', 'a2'],
      ['2026-02-03', 'save', 'a3'],
      ['2026-03-01', 'revise', 'a4'],
      ['2026-03-02', 'save', 'b2'],
      ['2026-03-05', 'save', 'a5'],
      ['2026-03-07', 'forget', 'a5'],
      ['2026-04-01', 'revise', 'a6']
    ]
  );
});

test('retain any earlier exposure even if a later request no longer includes the entry', () => {
  const ref = { libraryId: 'first', id: 'entry', revision: 1, sha256: 'text-digest' };
  const revisions = new Map([[JSON.stringify(Object.values(ref)), 'a1']]);
  const result = {
    mode: 'fixture',
    status: 'completed',
    modelCalls: 0,
    memory: {
      libraryId: 'first',
      mode: 'read-only',
      requests: [{ consumed: [ref] }, { consumed: [] }]
    }
  };
  assert.deepEqual(observe(result, 'first', revisions), ['a1']);
  assert.throws(() => observe(result, 'second', revisions), /INCOMPLETE/);
  for (const [field, value] of Object.entries({
    libraryId: 'other',
    id: 'other',
    revision: 2,
    sha256: 'stale'
  })) {
    const changed = structuredClone(result);
    changed.memory.requests[0].consumed[0][field] = value;
    assert.throws(() => observe(changed, 'first', revisions), /UNKNOWN_REVISION/);
  }
  result.memory.requests = [];
  assert.throws(() => observe(result, 'first', revisions), /INCOMPLETE/);
});

test('published runtime observations cover all ten pairs without model-quality claims', () => {
  const result = JSON.parse(
    readFileSync(new URL('../memory/runtime-result.json', import.meta.url))
  );
  assert.equal(result.modelCalls, 0);
  assert.equal(result.semanticQuality, 'unmeasured');
  assert.equal(result.suiteSha256, suiteSha256);
  assert.equal(result.rows.length, 10);
  const expected = {
    before: ['a1'],
    correction: ['a2'],
    ambiguous: [],
    scoped: ['a5'],
    expired: [],
    absent: [],
    isolation: ['b1'],
    superseded: ['a4'],
    future: ['a2'],
    changed: ['a6']
  };
  assert.deepEqual(
    result.rows.map((r) => r.id),
    Object.keys(expected)
  );
  for (const r of result.rows) {
    assert.deepEqual(r, {
      id: r.id,
      expected: expected[r.id],
      on: expected[r.id],
      off: [],
      ownerSelected: r.id !== 'ambiguous'
    });
  }
});
