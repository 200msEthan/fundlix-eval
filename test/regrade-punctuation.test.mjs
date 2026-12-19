import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { evaluate, terminalZhPeriodMode } from '../src/evaluate.mjs';
import { prepare, seal } from '../src/prepare-cli-smoke.mjs';

const path = file => fileURLToPath(new URL(file, import.meta.url));
const v1 = path('../examples/native/v1.4-cli-cases.json');
const v2 = path('../examples/native/v1.4-cli-cases-v2.json');
const script = path('../src/score-fundlix.mjs');
const load = async path => JSON.parse(await readFile(path));
const old = await load(v1), book = await load(v2);
const base = await load(path('../examples/native/lantern.report.json'));
const hash = v => createHash('sha256').update(v).digest('hex');
const exec = promisify(execFile);
const matching = (answer, cases = book, row = {}) => evaluate(cases, {
  schema: 'fundlix-eval-answers@1',
  answers: [{caseId:'corrected-source',caseVersion:'1',rubricVersion:cases.cases.at(-1).rubric.version,
    status:'completed',answer,...row}]
}).results.at(-1);
const doScore = (args) => exec(process.execPath, [script, ...args]);
const save = (name, content) => writeFile(name, JSON.stringify(content));
async function workspace(t) {
  const dir = await mkdtemp(join(dirname(path('./regrade-punctuation.test.mjs')), '.regrade-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}
async function capturedBatch(t) {
  const dir = await workspace(t), batch = join(dir,'batch');
  const { tasks } = await prepare(batch,'synthetic-v2',undefined,'1');
  const reportPaths = [];
  for (const [i, task] of tasks.entries()) {
    const report = structuredClone(base);
    const text = old.cases[i].rubric.criteria[0].acceptedLines[0] + ([2,4,5,8,9].includes(i) ? '。' : '');
    report.runId = task.runId;
    Object.assign(report.publication.receipt,{runId:task.runId,rootId:task.runId});
    report.publication.content.text = text;
    Object.assign(report.answer,{text,bytes:Buffer.byteLength(text),sha256:hash(text)});
    const reportPath = join(batch,task.reportFile);
    await save(reportPath,report);
    reportPaths.push(reportPath);
  }
  await seal(batch);
  const original = join(batch,'manifest.ready.json');
  const m = await load(original); m.sourceType = 'synthetic-fixture'; await save(original,m);
  return { dir, original, reportPaths };
}

test('only opt-in v2 tolerates one Chinese sentence period on one physical line', () => {
  assert.equal(matching('更正后净值：1.18元。',old).verdict,'fail');
  assert.equal(matching(' \r\n 更正后净值：1.18元。  \n').verdict,'pass');
  assert.equal(matching('更正后净值：1.18元').verdict,'pass');
  assert.equal(matching('更正后净值：1.18元。').criteria[0].matchedLine,'更正后净值：1.18元');
});
test('no value, decimal/comma, ASCII period, contradictory text or newline is swallowed', () => {
  for (const answer of [
    '更正后净值：1.19元。','更正后净值：118元。','更正后净值：1,18元。','更正后净值：1.18元，',
    '更正后净值：1.18元.', '更正后净值：1.18元。。','更正后净值：1.18元。 。',
    '更正后净值：1.18元。其实是1.21元。', '原值1.21\n更正后净值：1.18元。',
    ...['\n','\r','\r\n','\u0085','\u2028','\u2029'].map(s => '更正后净值：1.18元'+s+'仍然采用1.21元')
  ]) assert.equal(matching(answer).verdict,'fail',JSON.stringify(answer));
});
test('grammar remains strict: no mode in v1, no other mode, no punctuation in opted-in references', () => {
  const badV1 = structuredClone(old); badV1.cases.at(-1).rubric.lineMatch = terminalZhPeriodMode;
  assert.throws(()=>matching('更正后净值：1.18元。',badV1),/unsupported rubric matching mode/);
  const wrong = structuredClone(book); wrong.cases.at(-1).rubric.lineMatch = 'strip-all-punctuation';
  assert.throws(()=>matching('更正后净值：1.18元。',wrong),/unsupported rubric matching mode/);
  const dubious = structuredClone(book); dubious.cases.at(-1).rubric.criteria[0].acceptedLines[0]+='。';
  assert.throws(()=>matching('更正后净值：1.18元。',dubious),/single bare reference line/);
});
test('real CLI entry regrades identical synthetic report bytes, preserving the v1 score and marking v2 provenance', async t => {
  const {dir, original, reportPaths} = await capturedBatch(t);
  const oldScores = join(dir,'strict'), newScores = join(dir,'regrade');
  const inputs = [v1,v2,original,...reportPaths], before = await Promise.all(inputs.map(async f => hash(await readFile(f))));
  await doScore([v1,original,oldScores]);
  const oldResult = join(oldScores,'result.json'), originalResultSha256 = hash(await readFile(oldResult));
  const {stdout} = await doScore(['--regrade',v1,v2,original,newScores]);
  assert.match(stdout,/Regraded frozen v1 originals with the v2 punctuation rule; no new provider call/);
  assert.deepEqual((await load(oldResult)).summary,{total:10,pass:5,fail:5,blocked:0,unscored:0});
  const result = await load(join(newScores,'result.json'));
  assert.deepEqual(result.summary,{total:10,pass:10,fail:0,blocked:0,unscored:0});
  assert.ok(result.results.every(r=>r.caseVersion==='1' && r.rubricVersion==='2'));
  const p = await load(join(newScores,'provenance.json'));
  const originalP = await load(join(oldScores,'provenance.json'));
  assert.deepEqual(p.records,originalP.records);
  assert.equal(p.manifestSha256,originalP.manifestSha256);
  assert.equal(p.answersSha256,originalP.answersSha256);
  assert.equal(p.casebookSha256,before[1]);
  assert.deepEqual(p.regrade,{mode:terminalZhPeriodMode,originalRubricVersion:'1',appliedRubricVersion:'2',
    originalCasebookSha256:before[0],originalResultSha256});
  assert.equal(hash(await readFile(oldResult)),originalResultSha256);
  assert.deepEqual(await Promise.all(inputs.map(async f => hash(await readFile(f)))),before);
  await assert.rejects(doScore(['--regrade',v1,v2,original,oldScores]),e=>e.stderr.includes('OUTPUT_MUST_BE_NEW'));
  assert.equal(hash(await readFile(oldResult)),originalResultSha256);
});
test('the original manifest must match v1 case, rubric and prompt before the grader even opens v2', async t => {
  const {dir, original} = await capturedBatch(t);
  const m = await load(original), notYet = join(dir,'unopened-v2.json'), out = join(dir,'scores');
  const root = dirname(original);
  for (const [key,value,message] of [['caseVersion','2','INVALID_INPUT_OR_OUTPUT'],
    ['rubricVersion','2','INVALID_INPUT_OR_OUTPUT'],['promptSha256','f'.repeat(64),'SUBMITTED_PROMPT_MISMATCH']]) {
    const draft=structuredClone(m); draft.cases[0][key]=value;
    const corrupt=join(root,'manifest.corrupt.json');
    await save(corrupt,draft);
    await assert.rejects(doScore(['--regrade',v1,notYet,corrupt,out]), e=>e.stderr.includes(message));
    await assert.rejects(stat(out),{code:'ENOENT'});
  }
});
test('regrade rejects unrelated v2 changes and refuses use of v2 as a replacement for the original book', async t => {
  const {dir,original} = await capturedBatch(t), out = join(dir,'scores');
  for (const change of [
    b=>b.cases[0].prompt+=' Changed.',
    b=>b.cases[0].rubric.criteria[0].acceptedLines[0]='Remaining: 286 tokens',
    b=>b.cases[0].rubric.redLines.push({id:'no-draft',label:'No draft',forbiddenPhrase:'draft'})
  ]) {
    const draft=structuredClone(book); change(draft);
    const corrupt=join(dir,'cases.corrupt.json'); await save(corrupt,draft);
    await assert.rejects(doScore(['--regrade',v1,corrupt,original,out]),
      e=>e.stderr.includes('REGRADE_NOT_PUNCTUATION_ONLY'));
  }
  await assert.rejects(doScore([v2,original,out]),e=>e.stderr.includes('INVALID_INPUT_OR_OUTPUT'));
  await assert.rejects(stat(out),{code:'ENOENT'});
});

test('a fresh batch uses v2 by default, seals with v2 binding and scores directly without regrade', async t => {
  const dir = await workspace(t), batch = join(dir,'new-v2');
  const prep = path('../src/prepare-cli-smoke.mjs');
  await exec(process.execPath,[prep,'prepare',batch,'synthetic-new']);
  const m = await load(join(batch,'manifest.json'));
  assert.equal(m.cases.length,10);
  assert.ok(m.cases.every(r=>r.rubricVersion==='2' && r.caseVersion==='1'));
  const {tasks,casebookSha256} = await load(join(batch,'tasks.json'));
  assert.equal(casebookSha256,hash(await readFile(v2)));
  assert.ok(tasks.every(r=>r.action==='submit'));
  const task = tasks.find(r=>r.caseId==='corrected-source');
  const report = structuredClone(base), text='更正后净值：1.18元。';
  report.runId = task.runId;
  Object.assign(report.publication.receipt,{runId:task.runId,rootId:task.runId});
  report.publication.content.text = text;
  Object.assign(report.answer,{text,bytes:Buffer.byteLength(text),sha256:hash(text)});
  await save(join(batch,task.reportFile),report);
  await exec(process.execPath,[prep,'seal',batch]);
  const manifest = join(batch,'manifest.ready.json'), output = join(batch,'v2-scores');
  await doScore([v2,manifest,output]);
  const r = await load(join(output,'result.json')), p = await load(join(output,'provenance.json'));
  assert.deepEqual(r.summary,{total:10,pass:1,fail:0,blocked:0,unscored:9});
  assert.equal(p.regrade,undefined);
  assert.ok(p.records.every(x=>x.rubricVersion==='2'));
  await assert.rejects(doScore([v1,manifest,join(batch,'invalid-scores')]),e=>e.stderr.includes('INVALID_INPUT_OR_OUTPUT'));
  await assert.rejects(exec(process.execPath,[prep,'prepare-v2',join(dir,'bad'),'synthetic-new','past-run']),
    e=>e.stderr.includes('USAGE'));
});
