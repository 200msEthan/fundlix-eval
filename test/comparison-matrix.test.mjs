import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import test from 'node:test';
import { freezeSelection, selectionJson } from '../src/frozen-selection.mjs';
import { matrixMarkdown, planMatrix } from '../src/comparison-matrix.mjs';

const rel = name => fileURLToPath(new URL(name, import.meta.url));
const load = async file => JSON.parse(await readFile(file, 'utf8'));
const casebook = rel('../examples/native/v1.4-cli-cases-v2.json');
const configFile = rel('../examples/native/agent-model-matrix.json');
const book = await load(casebook);
const config = await load(configFile);
const choice = freezeSelection(book, await load(rel('../examples/native/frozen-strata.json')), 'matrix-demo');
const run = (file, ...args) => promisify(execFile)(process.execPath, [rel(file), ...args], { env: {} });

test('2 × 2 design uses the same denominator and distinguishes agent changes from model changes', () => {
  const p = planMatrix(book, choice, config);
  assert.equal(p.state, 'planned-only');
  assert.equal(p.caseIds.length, 5);
  assert.equal(p.plannedResultSlots, 20);
  assert.equal(p.comparisons.filter(c => c.factor === 'agent').length, 2);
  assert.equal(p.comparisons.filter(c => c.factor === 'model').length, 2);
  assert.equal(p.excluded.length, 2);
  const byId = new Map(p.candidates.map(c => [c.id, c]));
  for (const e of p.comparisons) {
    const a = byId.get(e.left), b = byId.get(e.right);
    assert.equal(a.agent !== b.agent, e.factor === 'agent');
    assert.equal(a.model !== b.model, e.factor === 'model');
  }
  assert.deepEqual(p.unpaired, []);
  assert.deepEqual(p, planMatrix(book, choice, { ...config, candidates: [...config.candidates].reverse() }));
});

test('different provider IDs with the same short model name do not create a same-model pair', () => {
  const p = planMatrix(book, choice, { ...config, candidates: [
    { id: 'a', agent: 'fundlix', model: 'one/small-v1' },
    { id: 'b', agent: 'opencode', model: 'two/small-v1' }
  ] });
  assert.deepEqual(p.comparisons, []);
  assert.deepEqual(p.unpaired, ['a', 'b']);
  assert.deepEqual(p.excluded, [{ left: 'a', right: 'b', reason: 'agent-and-model-both-differ' }]);
  assert.match(matrixMarkdown(p), /No Agent or model was run/);
  assert.match(matrixMarkdown(p), /Candidates with no eligible peer: a, b/);
});

test('invalid or ambiguous candidate identities and modified selection are refused', () => {
  const [a,b] = config.candidates;
  const plan = (...candidates) => planMatrix(book, choice, { ...config, candidates });
  assert.throws(() => plan(a, { ...b, id: a.id }), /DUPLICATE_MATRIX_CANDIDATE/);
  assert.throws(() => plan(a, { ...a, id: b.id }), /DUPLICATE_MATRIX_COMBINATION/);
  assert.throws(() => plan(a, { ...b, id: '../other' }), /INVALID_MATRIX_CANDIDATE/);
  assert.throws(() => plan(a, { ...b, model: 'fixture/auto' }), /INVALID_MATRIX_CANDIDATE/);
  assert.throws(() => plan(a, { ...b, model: 'small-v1' }), /INVALID_MATRIX_CANDIDATE/);
  assert.throws(() => plan(a, { ...b, key: 'not-accepted' }), /INVALID_MATRIX_CANDIDATE/);
  assert.throws(() => planMatrix(book, { ...choice, casebookSha256: '0'.repeat(64) }, config), /FROZEN_SELECTION_MISMATCH/);
});

test('CLI matrix emits an offline plan and all four prefixes prepare identical question bytes', async t => {
  const dir = await mkdtemp(join(process.cwd(), '.matrix-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const selection = join(dir, 'selection.json');
  await writeFile(selection, selectionJson(choice));
  const input = ['matrix', casebook, selection, configFile];
  const output = await run('../src/cli-batch.mjs', ...input);
  const p = JSON.parse(output.stdout);
  const presentation = await run('../src/cli-batch.mjs', ...input, '--markdown');
  assert.match(presentation.stdout, /Planned answer slots: \*\*20\*\*/);
  const lanes = await Promise.all(p.candidates.map(async c => {
    const lane = join(dir, c.id);
    await run('../src/prepare-cli-smoke.mjs', 'prepare-frozen', lane, c.runPrefix, selection);
    return { lane, prefix: c.runPrefix };
  }));
  const first = await load(join(lanes[0].lane, 'manifest.json'));
  const runIds = new Set();
  for (const { lane, prefix } of lanes) {
    const m = await load(join(lane, 'manifest.json'));
    assert.deepEqual(m.cases.map(c => [c.caseId, c.promptSha256]), first.cases.map(c => [c.caseId, c.promptSha256]));
    for (const c of m.cases) {
      assert.equal(c.runId, `${prefix}-${c.caseId}`);
      assert.equal(c.report, null);
      runIds.add(c.runId);
      assert.equal(await readFile(join(lane,'questions',`${c.caseId}.txt`),'utf8'),
        await readFile(join(lanes[0].lane,'questions',`${c.caseId}.txt`),'utf8'));
    }
  }
  assert.equal(runIds.size, 20);
});
