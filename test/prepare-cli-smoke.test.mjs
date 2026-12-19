import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { prepare, seal } from '../src/prepare-cli-smoke.mjs';
import { scoreFundlix } from '../src/score-fundlix.mjs';

const path = x => fileURLToPath(new URL(x, import.meta.url));
const bookPath = path('../examples/native/v1.4-cli-cases.json');
const load = async file => JSON.parse(await readFile(file));
const book = await load(bookPath), starter = await load(path('../examples/cases.json'));
const native = await load(path('../examples/native/lantern.report.json'));
const hash = text => createHash('sha256').update(text).digest('hex');
async function batch(t) {
  const dir = await mkdtemp(join(dirname(path('./prepare-cli-smoke.test.mjs')), '.smoke-case-'));
  t.after(() => rm(dir, {recursive:true,force:true}));
  return join(dir, 'batch');
}
async function putCapture(dir, item, a, options = {}) {
  const { runId, reportFile } = item;
  const body = { ...structuredClone(native), runId };
  body.answer = { ...body.answer, text: a, bytes: Buffer.byteLength(a), sha256: hash(a) };
  body.publication.content.text = a;
  Object.assign(body.publication.receipt, { runId, rootId: runId });
  await writeFile(join(dir, reportFile), JSON.stringify({ ...body, ...options }));
}

test('exactly ten frozen independent cases, including unchanged lantern first', async t => {
  const dir = await batch(t);
  const {tasks,casebookSha256} = await prepare(dir, 'smoke', 'prior-stage-lantern');
  const m = await load(join(dir, 'manifest.json'));
  assert.deepEqual(Object.keys(m), ['schema', 'sourceType', 'cases']);
  assert.equal(m.schema, 'fundlix-cli-report-manifest@1');
  assert.equal(m.cases.length,10);
  assert.deepEqual(book.cases[0], starter.cases[0]);
  assert.equal(casebookSha256,hash(await readFile(bookPath)));
  assert.equal(tasks[0].action,'read-existing');
  assert.equal(tasks[0].runId,'prior-stage-lantern');
  assert.ok(tasks.slice(1).every(r=>r.action==='submit'));
  for (const row of tasks) assert.equal(hash(await readFile(join(dir,row.questionFile))),row.promptSha256);
  assert.equal(await readFile(join(dir,tasks[0].questionFile),'utf8'),starter.cases[0].prompt);
  await assert.rejects(prepare(dir,'smoke'), {code:'EEXIST'});
});

test('sealing ten native captures yields ten graded replies without a provider; a wrong answer fails', async t => {
  const dir = await batch(t);
  const {tasks} = await prepare(dir, 'smoke');
  const active = path('../examples/native/v1.4-cli-cases-v2.json');
  assert.ok((await load(join(dir,'manifest.json'))).cases.every(row=>row.rubricVersion==='2'));
  for (const [i, task] of tasks.entries()) {
    await putCapture(dir,task,book.cases[i].rubric.criteria[0].acceptedLines[0]+'。');
  }
  const { outputName } = await seal(dir);
  let score = JSON.parse((await scoreFundlix(active,join(dir,outputName))).resultJson);
  assert.deepEqual(score.summary,{total:10,pass:10,fail:0,blocked:0,unscored:0});
  await putCapture(dir,tasks[4],'能比较：能');
  await seal(dir,'manifest.revised.json');
  score = JSON.parse((await scoreFundlix(active,join(dir,'manifest.revised.json'))).resultJson);
  assert.deepEqual(score.summary,{total:10,pass:9,fail:1,blocked:0,unscored:0});
});

test('missing reports keep denominator; mismatched Run and mutated question stop sealing', async t => {
  const dir = await batch(t);
  const {tasks} = await prepare(dir,'smoke','prior-stage-lantern');
  await putCapture(dir,tasks[0],'Remaining: 285 tokens');
  assert.equal((await seal(dir)).captures,1);
  const score = JSON.parse((await scoreFundlix(bookPath,join(dir,'manifest.ready.json'))).resultJson);
  assert.deepEqual(score.summary,{total:10,pass:1,fail:0,blocked:0,unscored:9});
  await putCapture(dir,tasks[1],'少存本金：36000元',{runId:'wrong-run-id'});
  await assert.rejects(seal(dir,'manifest.wrong.json'),/REPORT_RUN_ID_MISMATCH/);
  await writeFile(join(dir,tasks[0].questionFile),'different question');
  await assert.rejects(seal(dir,'manifest.wrong.json'),/SUBMISSION_QUESTION_BYTES_CHANGED/);
});

test('duplicate existing Run ID and invalid prefix both fail before writing', async t => {
  const dir = await batch(t);
  await assert.rejects(prepare(dir,'smoke','smoke-career-buffer'),/INVALID_OR_DUPLICATE_RUN_ID/);
  await assert.rejects(prepare(dir,'../outside'),/INVALID_RUN_ID/);
  assert.equal((await prepare(dir,'smoke')).tasks.length,10);
});
