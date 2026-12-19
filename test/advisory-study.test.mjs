import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { hash, hex, suiteSha256 } from '../pilot/freeze.mjs';

const load = (file) =>
  readFileSync(new URL('../pilot/results/' + file + '.json', import.meta.url), 'utf8');
const raw = load('advisory');
const d = JSON.parse(raw);
const models = JSON.parse(load('models'));
test('advisory statistics bind the original frozen population and separate reviewer identity', () => {
  assert.equal(d.schema, 'fundlix-advisory-study@1');
  assert.equal(d.source, 'luna');
  assert.equal(d.originalEvidenceSha256, models.reports[d.source].evidenceSha256);
  assert.equal(d.judge, models.controls.models.terra);
  assert.notEqual(d.judge, models.controls.models[d.source]);
  assert.equal(d.cliSha, models.controls.candidateSha);
  assert.equal(d.suiteSha256, suiteSha256);
  assert.equal(d.promptSha256, hash(d.rubric + '\n' + d.output + '\n'));
  for (const k of ['settingsSha256', 'bindingsSha256', 'observationSha256', 'planSha256'])
    assert.ok(hex(d[k]));
  assert.equal(d.humanReviews, 0);
  assert.equal(d.costMicrosUsd, null);
  assert.doesNotMatch(
    raw,
    /"(?:ticket|answer|candidate|runId|reason|trace|requestId|verdict|apiKey)"\s*:|sk-proj-|\/Users\//i
  );
});
test('all strict rows contribute once, including failures and nonjudgments', () => {
  const source = models.reports.luna.rows;
  const sizes = { strictPass: 0, basisOnly: 0, other: 0 };
  for (const s of source)
    sizes[s.verdict === 'pass' ? 'strictPass' : s.value && s.references ? 'basisOnly' : 'other']++;
  assert.deepEqual(Object.keys(d.groups).sort(), Object.keys(sizes).sort());
  assert.equal(d.planned, source.length);
  assert.equal(d.submitted, d.planned);
  assert.equal(d.received, d.submitted);
  let supported = 0;
  for (const [id, counts] of Object.entries(d.groups)) {
    assert.deepEqual(
      Object.keys(counts).sort(),
      ['contradicted', 'indeterminate', 'invalid', 'unavailable', 'unsupported', 'supported'].sort()
    );
    assert.ok(Object.values(counts).every((n) => Number.isSafeInteger(n) && n >= 0));
    assert.equal(
      Object.values(counts).reduce((a, b) => a + b, 0),
      sizes[id]
    );
    assert.equal(counts.invalid + counts.unavailable, 0);
    supported += counts.supported;
  }
  assert.equal(supported, 29);
  assert.equal(d.groups.strictPass.unsupported, 1);
  assert.equal(d.groups.basisOnly.supported, 11);
});
