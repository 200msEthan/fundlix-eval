import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { prompts, summarize } from '../memory/paraphrases.mjs';
import { keyword } from '../memory/runtime.mjs';
import { hash } from '../pilot/freeze.mjs';
test('dated pairs retain the same context without the keyword', () => {
  assert.equal(prompts.length, 30);
  for (let i = 0; i < 30; i += 3) {
    const [a, b, c] = prompts.slice(i, i + 3);
    assert.deepEqual(b.slice(1, 4), a.slice(1, 4));
    assert.deepEqual(c.slice(1, 4), a.slice(1, 4));
    assert.equal(keyword(b[4]), a[2]);
    assert.equal(keyword(c[4]), c[4]);
  }
});
test('recompute both modes from frozen observed record ids', () => {
  const read = (name) => readFileSync(new URL('../memory/' + name, import.meta.url));
  const r = JSON.parse(read('paraphrase-results.json'));
  assert.equal(r.frozen, hash(read('paraphrases-v1.json')));
  assert.equal(r.modelCalls, 0);
  assert.equal(r.revision, 'f6f07c0ade981c93786b214d6100e4269978ffd7');
  for (const strategy of Object.values(r.strategies))
    for (const mode of ['off', 'on']) {
      const s = strategy[mode];
      const rows = s.observations.flatMap(({ id, records }) =>
        records.map((ids, n) => ({ id: id + '-' + n, [mode]: ids }))
      );
      assert.deepEqual(summarize(rows, mode), s);
      assert.equal(s.unnecessary.observed, 9);
      assert.equal(s.unnecessary.improper, 0);
    }
  assert.equal(r.strategies.field.on.pairs.kept, 14);
  assert.equal(r.strategies.keyword.on.pairs.lost, 7);
  assert.equal(r.strategies.literal.on.pairs.neither, 14);
});
test('missing, empty, foreign, premature and stale observations', () => {
  const r = summarize(
    [
      { id: 'before-0', on: [] },
      { id: 'before-1', on: ['a1'] },
      { id: 'future-0', on: ['a6', 'b1'] },
      { id: 'expired-0', on: ['a5'] },
      { id: 'ambiguous-0', on: [] }
    ],
    'on'
  );
  assert.equal(r.pairs.gained, 1);
  assert.equal(r.pairs.missing, 13);
  assert.deepEqual(r.risks, { future: 1, expired: 1, foreign: 1, offRetrieval: 0 });
  assert.deepEqual(r.unnecessary, { missing: 7, improper: 1, observed: 2 });
});
