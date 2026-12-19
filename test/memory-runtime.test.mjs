import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { timeline, observe } from '../memory/runtime.mjs';
import { retrievalReport, suiteSha256 } from '../memory/compare.mjs';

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

const capture = () => JSON.parse(readFileSync(new URL('../memory/runtime-result.json', import.meta.url)));

test('runtime retrieval denominators exclude all simulated answers', () => {
  const result = retrievalReport(capture());
  assert.deepEqual(result.on.recall, {hits: 7, of: 7, rate: 1});
  assert.equal(result.off.recall.hits, 0);
  assert.equal(result.on.retrievalWithoutNeed.of, 3);
  for (const arm of [result.off, result.on]) {
    assert.equal(arm.foreignRetrieval.hits, 0);
    assert.equal(arm.knownRetrieval, 10);
    assert.equal(arm.accuracy, null);
    assert.ok(arm.rows.every(r => r.correctWithRecall === null));
  }
});

test('retain missing observations and identify stale, future, foreign and OFF retrieval', () => {
  const c = capture();
  c.rows.find(r => r.id === 'correction').on = ['a1', 'a6', 'b1'];
  c.rows.find(r => r.id === 'before').off = ['a1'];
  c.rows.find(r => r.id === 'expired').on = null;
  c.rows = c.rows.filter(r => r.id !== 'absent');
  const { off, on } = retrievalReport(c);
  assert.equal(on.knownRetrieval, 8);
  assert.equal(on.planned, 10);
  assert.equal(on.retrievalWithoutNeed.of, 1);
  assert.equal(on.staleRetrieval.hits, 1);
  assert.equal(on.futureRetrieval.hits, 1);
  assert.equal(on.foreignRetrieval.hits, 1);
  assert.equal(off.inappropriateRetrieval.hits, 1);
});

test('reject changed truth, duplicate evidence, simulated answers and changed runtime', () => {
  for (const change of [
    c => c.rows[0].expected = [],
    c => c.rows.push(c.rows[0]),
    c => c.rows[0].answer = 'AA',
    c => c.revision = 'another',
    c => c.modelCalls = 1
  ]) {
    const c = capture();
    change(c);
    assert.throws(() => retrievalReport(c));
  }
});
