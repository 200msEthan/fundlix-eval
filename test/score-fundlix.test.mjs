import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { scoreFundlix } from '../src/score-fundlix.mjs';

const path = x => fileURLToPath(new URL(x, import.meta.url));
const cases = path('../examples/cases.json'), fixture = path('../examples/native/manifest.json');
const exec = promisify(execFile);
const hash = text => createHash('sha256').update(text).digest('hex');
const load = async file => JSON.parse(await readFile(file));
async function local(t) {
  const dir = await mkdtemp(join(dirname(path('./score-fundlix.test.mjs')), '.score-case-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  return dir;
}
test('one-command demo scores the original synthetic bytes and binds result and frozen question', async () => {
  const {resultJson, provenanceJson, markdown} = await scoreFundlix(cases, fixture);
  const report = JSON.parse(resultJson), p = JSON.parse(provenanceJson);
  assert.deepEqual(report.summary, {total:1,pass:1,fail:0,blocked:0,unscored:0});
  assert.equal(report.results[0].criteria[0].matchedLine, 'Remaining: 285 tokens');
  assert.equal(hash(resultJson), p.resultSha256);
  assert.equal(hash(await readFile(cases)), p.casebookSha256);
  assert.equal(hash((await load(cases)).cases[0].prompt), p.records[0].promptSha256);
  assert.equal(p.sourceType, 'synthetic-fixture');
  assert.equal(p.records[0].usage, 'unknown');
  assert.match(markdown, /Synthetic CLI report fixture/);
});
test('wrong question cannot silently borrow a correct answer; failed binding writes nothing', async t => {
  const dir = await local(t), wrong = join(dir, 'cases.json'), out = join(dir, 'result');
  const b = await load(cases); b.cases[0].prompt += ' Changed after submission.';
  await writeFile(wrong, JSON.stringify(b));
  await assert.rejects(exec(process.execPath,[path('../src/score-fundlix.mjs'),wrong,fixture,out]),
    e => e.stderr.includes('SUBMITTED_PROMPT_MISMATCH'));
  assert.deepEqual(await readdir(dir), ['cases.json']);
});
test('a known run without original text stays in the submission denominator and unscored', async t => {
  const dir = await local(t), m = await load(fixture);
  m.sourceType = 'operator-capture'; m.cases[0].report = null;
  const file = join(dir, 'manifest.json'); await writeFile(file, JSON.stringify(m));
  const result = await scoreFundlix(cases, file);
  const r = JSON.parse(result.resultJson);
  assert.deepEqual(r.summary, {total:1,pass:0,fail:0,blocked:0,unscored:1});
  assert.equal(r.results[0].points, null);
  assert.match(result.markdown, /does not attest to a provider call/);
});
test('native scoring produces three local review files without raw-answer envelope, refuses replacement', async t => {
  const dir = await local(t), out = join(dir, 'out');
  const args=[path('../src/score-fundlix.mjs'),cases,fixture,out];
  const { stdout }=await exec(process.execPath,args); assert.match(stdout,/Points: 1\/1/);
  assert.deepEqual((await readdir(out)).sort(),['provenance.json','result.json','result.md']);
  await assert.rejects(exec(process.execPath,args),e=>e.stderr.includes('OUTPUT_MUST_BE_NEW'));
});
