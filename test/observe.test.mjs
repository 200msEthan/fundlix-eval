import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { observe, start } from '../integrations/observe.mjs';
const testDir=dirname(fileURLToPath(import.meta.url));
const template=JSON.parse(await readFile(new URL('../examples/native/lantern.report.json',import.meta.url)));
const hash=s=>createHash('sha256').update(s).digest('hex');
async function context(t) {
  const dir=await mkdtemp(join(testDir,'.observe-')); t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch=join(dir,'batch'), {tasks}=await prepare(batch,'fixture',undefined,'2','synthetic-fixture');
  async function capture(i, text, mutate=()=>{}) {
    const task=tasks[i], r=structuredClone(template);
    r.runId=task.runId; Object.assign(r.publication.receipt,{runId:r.runId,rootId:r.runId});
    Object.assign(r.answer,{text,sha256:hash(text),bytes:Buffer.byteLength(text)});
    r.publication.content.text=text;mutate(r);
    const dst=join(batch,task.reportFile);await writeFile(dst+'.part', JSON.stringify(r));await rename(dst+'.part',dst);
    return dst;
  }
  return {batch,tasks,capture};
}
test('report-arrival changes pending to pass; duplicate notifications and restarts reuse one immutable score',async t=>{
  const {batch,capture}=await context(t), events=[];
  const stop=await start(batch,rows=>events.push(rows),{intervalMs:50});
  try{
    assert.equal(events[0].length,10);assert.ok(events[0].every(r=>r.state==='pending'));
    await capture(0,'Remaining: 285 tokens。');
    for(let i=0;i<100 && events.at(-1)[0].state!=='pass';i++)await delay(20);
    assert.equal(events.at(-1)[0].state,'pass');
  }finally{await stop();}
  const status=events.at(-1), files=await readdir(join(batch,'live-scores'));assert.equal(files.length,1);
  const fp=join(batch,'live-scores',files[0]), before=await readFile(fp);
  await capture(0,'Remaining: 285 tokens。');
  const a=await observe(batch), b=await observe(batch);
  assert.deepEqual(await Promise.all([a.reconcile(),b.reconcile()]),[status,status]);
  assert.deepEqual(await readdir(join(batch,'live-scores')),files);
  assert.deepEqual(await readFile(fp),before);assert.ok(!before.includes('Remaining:'));
});
test('a bad original cannot poison another case; a published wrong answer is fail, not pending',async t=>{
  const {batch,capture}=await context(t);
  await capture(0,'Remaining: 285 tokens。',r=>{r.publication.receipt.runId='other-run';});
  await capture(1,'fictional incorrect answer');
  const rows=await (await observe(batch)).reconcile();
  assert.deepEqual([rows[0].state,rows[0].points,rows[0].reason],['unscored',null,'REPORT_PUBLICATION_BINDING']);
  assert.equal(rows[1].state,'fail');assert.equal(rows[1].points,0);
  assert.ok(rows.slice(2).every(r=>r.state==='pending'));
});
test('missing receipts for model usage do not matter; pending native runs do not become passes',async t=>{
  const {batch,capture}=await context(t);
  await capture(0,'Remaining: 285 tokens',r=>{r.status='active';});
  const rows=await (await observe(batch)).reconcile();assert.equal(rows[0].state,'pending');
  assert.deepEqual(await readdir(join(batch,'live-scores')),[]);
});
test('historical v1 is not silently rebound by a live observer',async t=>{
  const dir=await mkdtemp(join(testDir,'.observe-v1-'));t.after(()=>rm(dir,{recursive:true,force:true}));
  const batch=join(dir,'old');await prepare(batch,'fixture',undefined,'1','synthetic-fixture');
  await assert.rejects(observe(batch),/INVALID_V2_BINDINGS/);
});
