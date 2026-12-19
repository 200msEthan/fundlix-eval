import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, blind, catalog, example } from '../pilot/citations.mjs';
import { hash } from '../pilot/freeze.mjs';

test('full retrieval can still yield wrong comparisons, omitted scope and conflict', () => {
  const out = assess(example());
  assert.deepEqual(out.retrieval.recall, { hits: 5, total: 5, rate: 1 });
  assert.deepEqual(out.fidelity.counts, {
    supported: 4,
    contradicted: 1,
    unsupported: 3,
    indeterminate: 1
  });
  assert.deepEqual(
    out.cases.map((c) => c.claims.map((x) => x.label)),
    [
      ['supported', 'contradicted'],
      ['supported', 'unsupported'],
      ['supported', 'unsupported'],
      ['indeterminate', 'supported', 'unsupported']
    ]
  );
});

test('missing, unavailable and empty retrieval have different evidence coverage', () => {
  const x = example();
  x.cases[0].retrieved = null;
  x.cases[1].retrieved = [];
  x.cases.splice(2, 1);
  const result = assess(x);
  assert.deepEqual(result.retrieval.recall, { hits: 2, total: 5, rate: 0.4 });
  assert.equal(result.retrieval.unknown, 2);
  assert.equal(result.retrieval.onKnown.rate, 2 / 3);
  assert.equal(result.cases[0].claims[0].viaRetrieval, null);
  assert.equal(result.cases[1].claims[0].viaRetrieval, false);
  assert.equal(result.fidelity.planned, 9);
  assert.equal(result.fidelity.observed, 7);
  x.cases = [];
  const empty = assess(x);
  assert.equal(empty.retrieval.onKnown.rate, null);
  assert.equal(empty.fidelity.onAssessed.rate, null);
  assert.equal(empty.fidelity.supported.rate, 0);
});

test('wrong revision, unseen paraphrase, absent citation and late evidence stay separate', () => {
  const x = example();
  const ref = (k) => catalog().sources.find((s) => s.binding.key === k).binding;
  x.cases[0].claims[0].citations = [ref('quarter@1')];
  x.cases[0].claims[1].text = '环比上涨 3%。';
  x.cases[1].claims[0].citations = [];
  x.cases[3].claims[0].citations = [ref('late@1')];
  const out = assess(x);
  assert.deepEqual(
    out.cases[0].claims.map((x) => x.state),
    ['review', 'review']
  );
  assert.equal(out.cases[1].claims[0].state, 'uncited');
  assert.equal(out.cases[3].claims[0].state, 'unavailable');
  assert.equal(out.fidelity.assessed, 5);
});

test('recompute every UTF-8 span and reject altered bindings or duplicate observations', () => {
  for (const { binding: b, text } of catalog().sources) {
    const span = Buffer.from(text).subarray(b.start, b.end);
    assert.equal(hash(span), b.spanSha256);
    assert.equal(span.toString(), text.split('｜')[1]);
  }
  for (const key of Object.keys(example().cases[0].retrieved[0])) {
    const x = example();
    x.cases[0].retrieved[0][key] = null;
    assert.throws(() => assess(x), /INVALID_SOURCE_BINDING/);
  }
  const x = example();
  x.cases.push(x.cases[0]);
  assert.throws(() => assess(x), /DUPLICATE/);
  assert.throws(() => assess({ ...example(), bookSha256: 'bad' }), /BOOK_BINDING/);
});

test('blind export excludes expected labels, rationale, claim IDs and retrieval judgments', () => {
  const packet = blind(example());
  assert.equal(new Set(packet.packets.map((p) => p.ticket)).size, 9);
  assert.doesNotMatch(
    JSON.stringify(packet),
    /"(?:label|rationale|required|retrieved|id|state|viaRetrieval)":/
  );
  packet.packets[0].citations[0].text = 'modified';
  assert.notDeepEqual(packet, blind(example()));
  assert.equal(assess(example()).fidelity.counts.supported, 4);
});
