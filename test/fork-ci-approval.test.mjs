import assert from 'node:assert/strict';
import test from 'node:test';
import {approveOnce, guard} from '../scripts/fork-ci-approval.mjs';

const repository = 'hpoenixf/fundlix-eval', now = 500, head = 'a'.repeat(40), runId = 4;
const approval = {verifiedOwner: true, repository, action:'approve-fork-package-ci',
  prNumber: 2, runId, head, confirmedAt: 100, expiresAt: 600};
const pr = {number:2, state:'open', uniqueHeadOnBase:true,
  base:{ref:'main',repo:{full_name:repository}},
  head:{ref:'fix',sha:head,repo:{full_name:'contributor/fundlix-eval',fork:true}}};
const run = {id:runId, repository:{full_name:repository},head_sha:head,
  head_branch:'fix',head_repository:pr.head.repo,event:'pull_request',
  path:'.github/workflows/package.yml',status:'completed',conclusion:'action_required',pull_requests:[{number:2}]};

test('admit the exact package run only, and fail closed for renamed or unrelated workflows', () => {
  assert.equal(guard(approval,pr,run,now),'eligible');
  for (const partial of [{path:'.github/workflows/publish.yml'}, {event:'push'},
    {head_sha:'b'.repeat(40)}, {id:5}, {repository:{full_name:'other/fundlix-eval'}},
    {pull_requests:[{number:8}]}, {pull_requests:[{number:2},{number:8}]}, {head_branch:'other'}]) {
    assert.equal(guard(approval,pr,{...run,...partial},now),'binding-mismatch');
  }
  assert.equal(guard(approval,{...pr,head:{...pr.head,sha:'b'.repeat(40)}},run,now),'binding-mismatch');
});
test('an empty fork list needs a unique PR and the full external head tuple', () => {
  assert.equal(guard(approval,pr,{...run,pull_requests:[]},now),'eligible');
  assert.equal(guard(approval,{...pr,uniqueHeadOnBase:false},{...run,pull_requests:[]},now),'binding-mismatch');
});
test('refuse unverified or expired approvals and runs already queued', () => {
  assert.equal(guard({...approval,verifiedOwner:false},pr,run,now),'invalid-approval');
  assert.equal(guard(approval,pr,run,600),'invalid-approval');
  assert.equal(guard(approval,pr,{...run,status:'queued',conclusion:null},now),'not-awaiting-approval');
});
test('reserve once, read back and distinguish queued from green', async () => {
  let sends=0, reads=0;const seen=new Set();
  const ledger={claim:async key=>!seen.has(key)&&(seen.add(key),true)};
  const api={read:async()=>({pr,run:++reads===3?{...run,status:'queued',conclusion:null}:run}),
    approveOriginalRun:async id=>(assert.equal(id,runId),sends++,201)};
  assert.deepEqual(await approveOnce(approval,api,ledger,()=>now),{state:'observed',status:'queued',conclusion:null});
  assert.deepEqual(await approveOnce(approval,api,ledger,()=>now),{state:'already-attempted'});
  assert.equal(sends,1);
});
test('a head change after reservation sends nothing', async () => {
  let reads=0;
  const api={read:async()=>({pr,run:++reads===2?{...run,head_sha:'b'.repeat(40)}:run}),
    approveOriginalRun:async()=>assert.fail('must not send')};
  assert.deepEqual(await approveOnce(approval,api,{claim:async()=>true},()=>now),{state:'binding-mismatch'});
});
test('timeout with no matching readback is not repeated',async()=>{
  let calls=0;
  const api={read:async()=>({pr,run}),approveOriginalRun:async()=>{calls++; throw Error('deadline');}};
  assert.deepEqual(await approveOnce(approval,api,{claim:async()=>true},()=>now),{state:'unknown-no-retry'});
  assert.equal(calls,1);
});

test('unverified records cannot even select a network read', async () => {
  const api={read:async()=>assert.fail('must not read')};
  assert.deepEqual(await approveOnce({...approval,verifiedOwner:false},api,{},()=>now),
    {state:'invalid-approval'});
});
