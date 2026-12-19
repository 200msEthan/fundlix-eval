import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { prepare, seal } from '../src/prepare-cli-smoke.mjs';

const path=name=>fileURLToPath(new URL(name,import.meta.url)), script=path('../src/cli-batch.mjs');
const exec=promisify(execFile);
const run=async (...args)=>JSON.parse((await exec(process.execPath,[script,...args],{env:{}})).stdout);
const load=async f=>JSON.parse(await readFile(f));
const hash=text=>createHash('sha256').update(text).digest('hex');
const template=await load(path('../examples/native/lantern.report.json'));
async function local(t) {
  const dir=await mkdtemp(join(dirname(path('./cli-batch.test.mjs')),'.batch-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  return join(dir,'smoke');
}
async function capture(batch,task,text,extra={}) {
  const report=structuredClone(template);
  report.runId=task.runId;
  Object.assign(report.publication.receipt,{runId:task.runId,rootId:task.runId});
  report.publication.content.text=text;
  Object.assign(report.answer,{text,bytes:Buffer.byteLength(text),sha256:hash(text)});
  const file=join(batch,task.reportFile);
  await writeFile(file,JSON.stringify({...report,...extra})+'\n');
  return file;
}

test('one-command demo uses ten synthetic native reports, v2 scores and zero real model requests', async t=>{
  const batch=await local(t), first=await run('demo',batch);
  assert.equal(first.sourceType,'synthetic-fixture');
  assert.equal(first.rubricVersion,'2');
  assert.equal(first.provider.realRequests,0);
  assert.equal(first.provider.usage,'not-applicable');
  assert.deepEqual(first.scoring,{total:10,pass:10,fail:0,blocked:0,unscored:0});
  assert.equal((await readdir(join(batch,'reports'))).length,10);
  const capture=await load(join(batch,'reports','corrected-source.report.json'));
  assert.equal(capture.answer.text,'更正后净值：1.18元。');
  const provenance=await load(join(first.outputDirectory,'provenance.json'));
  assert.ok(provenance.records.every(r=>r.rubricVersion==='2'));
  const result=join(first.outputDirectory,'result.json'), before=await stat(result);
  const stateBefore=await readdir(join(batch,'demo-state'));
  assert.deepEqual(await run('demo',batch),first);
  assert.deepEqual(await run('score',batch),first);
  assert.equal((await stat(result)).mtimeMs,before.mtimeMs);
  assert.deepEqual(await readdir(join(batch,'demo-state')),stateBefore);
});

test('an interrupted synthetic submit remains unscored and is not executed again', async t=>{
  const batch=await local(t);
  const {tasks}=await prepare(batch,'offline-demo',undefined,'2','synthetic-fixture');
  const interrupted=tasks.find(r=>r.caseId==='corrected-source'), dir=join(batch,'demo-state');
  await mkdir(dir);
  await writeFile(join(dir,interrupted.runId+'.attempt'),'previous attempt\n');
  await writeFile(join(dir,interrupted.runId+'.submitted.json'),JSON.stringify({caseId:interrupted.caseId}));
  const out=await run('demo',batch);
  assert.deepEqual(out.scoring,{total:10,pass:9,fail:0,blocked:0,unscored:1});
  assert.equal(out.execution.pending,1);
  assert.deepEqual(await run('demo',batch),out);
  await assert.rejects(stat(join(dir,interrupted.runId+'.finished.json')),{code:'ENOENT'});
});
test('saved native mode never runs CLI; errors and unknowns remain unscored with a ten-case denominator', async t=>{
  const batch=await local(t), {tasks}=await prepare(batch,'operator',undefined,'2');
  const a=await capture(batch,tasks[0],'Remaining: 285 tokens');
  await capture(batch,tasks[1],'synthetic diagnostic',{status:'failed',code:'TIMEOUT'});
  await capture(batch,tasks[2],'synthetic diagnostic',{status:'failed',code:'MODEL_OUTCOME_UNKNOWN'});
  await capture(batch,tasks[3],'符合：B。');
  const old=await run('score',batch);
  assert.equal(old.sourceType,'operator-capture');
  assert.deepEqual(old.execution,{completed:2,pending:7,failed:1,missing:0});
  assert.deepEqual(old.scoring,{total:10,pass:1,fail:1,blocked:0,unscored:8});
  assert.equal(old.provider.realRequests,null);
  assert.equal(old.provider.usage,'unknown');
  const state=join(batch,'demo-state'), summaryFile=join(old.outputDirectory,'summary.json');
  await assert.rejects(stat(state),{code:'ENOENT'});
  await assert.rejects(exec(process.execPath,[script,'demo',batch]),e=>e.stderr.includes('DEMO_REQUIRES_SYNTHETIC_BATCH'));
  assert.deepEqual(await run('score',batch),old);
  const prior=await readFile(summaryFile);
  await capture(batch,tasks[4],'能比较：不能。');
  const next=await run('score',batch);
  assert.notEqual(next.snapshotSha256,old.snapshotSha256);
  assert.equal(next.scoring.pass,2);
  assert.deepEqual(await readFile(summaryFile),prior);
  assert.equal(hash(await readFile(a)),(await load(join(old.outputDirectory,'provenance.json'))).records[0].reportSha256);
});
test('mismatched saved-run identity is rejected and no score snapshot exists', async t=>{
  const batch=await local(t), {tasks}=await prepare(batch,'operator',undefined,'2');
  await capture(batch,tasks[0],'Remaining: 285 tokens',{runId:'not-this-run'});
  await assert.rejects(exec(process.execPath,[script,'score',batch]),e=>e.stderr.includes('REPORT_RUN_ID_MISMATCH'));
  assert.ok((await readdir(batch)).every(n=>!n.startsWith('scores.')));
});

test('batch regrade uses the original v1 sealed bytes and scores with v2 without refreshing any capture', async t=>{
  const batch=await local(t), {tasks}=await prepare(batch,'frozen-v1',undefined,'1');
  const raw=await capture(batch,tasks[0],'Remaining: 285 tokens。');
  let {outputName}=await seal(batch,'manifest.frozen.json');
  const original=join(batch,outputName), files=[original,raw];
  const before=await Promise.all(files.map(f=>readFile(f)));
  const strict=await run('score',batch);
  assert.deepEqual(strict.scoring,{total:10,pass:0,fail:1,blocked:0,unscored:9});
  const strictResult=await readFile(join(strict.outputDirectory,'result.json'));
  const updated=await run('regrade',batch,outputName);
  assert.equal(updated.operation,'regrade');
  assert.equal(updated.rubricVersion,'2');
  assert.equal(updated.provider.realRequests,null);
  assert.deepEqual(updated.scoring,{total:10,pass:1,fail:0,blocked:0,unscored:9});
  const provenance=await load(join(updated.outputDirectory,'provenance.json'));
  assert.equal(provenance.manifestSha256,hash(before[0]));
  assert.equal(provenance.records[0].reportSha256,hash(before[1]));
  assert.equal(provenance.regrade.originalResultSha256,hash(strictResult));
  assert.deepEqual(await Promise.all(files.map(f=>readFile(f))),before);
  assert.deepEqual(await readFile(join(strict.outputDirectory,'result.json')),strictResult);
  assert.deepEqual(await run('regrade',batch,outputName),updated);
});
