import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { bindInputs, reconcile } from '../advisory/judge-reconcile.mjs';

const hash = value => createHash('sha256').update(value, 'utf8').digest('hex');
const makeFixture = (sourceType = 'synthetic-fixture') => {
  const source = {sourceId:'filing-1', text:'虚构年报：净值为 1.08 元。\r\n'};
  const caseRow = (itemId,answer,risk) => {
    const metadata = {itemId,caseId:itemId,caseVersion:'1',criterionId:'fidelity',runId:'run-'+itemId,risk,
      answerSha256:answer === null ? null : hash(answer),sources:[{sourceId:source.sourceId,sha256:hash(source.text)}]};
    return [metadata,{itemId,answer,sources:[{...source}]}];
  };
  const rows = [caseRow('case-a','净值为 1.08 元。\n','standard'),
    caseRow('case-b','净值为 1.80 元。','high'),
    caseRow('case-c','目前找不到证据。','standard'),
    caseRow('case-d',null,'standard')];
  const plan = {schema:'fundlix-eval-advisory-plan@1',sourceType,
    judge:{modelRevision:'fixture-judge-v1',promptSha256:hash('judge prompt'),rubricSha256:hash('judge rubric')},
    items:rows.map(x=>x[0])};
  const planSha256 = hash(JSON.stringify(plan,null,2)+'\n');
  const originals = {schema:'fundlix-eval-advisory-originals@1',sourceType,items:rows.map(x=>x[1])};
  const decision = (itemId, verdict, reason) => ({itemId,verdict,reason,evidenceIds:['filing-1']});
  const judgments = {schema:'fundlix-eval-advisory-judgments@1',sourceType,planSha256,items:[
    {...decision('case-a','supported','Matches the recorded value.'),providerRequestId:null},
    {...decision('case-b','supported','Mistook the order of the decimals.'),providerRequestId:null},
    {...decision('case-c','indeterminate','Needs an independent reader.'),providerRequestId:null},
  ]};
  const reviews = {schema:'fundlix-eval-advisory-reviews@1',sourceType,planSha256,items:[
    {...decision('case-a','supported','Confirmed exact value.'),reviewerId:'reader-one'},
    {...decision('case-b','contradicted','Report states a different decimal.'),reviewerId:'reader-one'},
  ]};
  return {plan,planSha256,originals,judgments,reviews};
};
const run = f => reconcile(f.plan,f.planSha256,f.originals,f.judgments,f.reviews);

test('holds both decisions, independent reasons and all planned rows without exposing source/answer text', () => {
  const f=makeFixture(), report=run(f);
  assert.equal(report.advisoryOnly,true);
  assert.deepEqual(report.disagreements,['case-b']);
  assert.deepEqual(report.rows[1].secondReviewReasons,['HIGH_RISK','DISAGREEMENT']);
  assert.equal(report.rows[1].judge.reason,'Mistook the order of the decimals.');
  assert.equal(report.rows[1].human.reason,'Report states a different decimal.');
  assert.equal(report.rows[1].judge.verdict,'supported');
  assert.equal(report.rows[1].human.verdict,'contradicted');
  assert.equal(report.binding.plannedCases,4);
  assert.equal(report.binding.itemsWithOriginalAnswer,3);
  assert.deepEqual(report.summary,{
    'no-original':1,agree:1,disagree:1,'awaiting-human':1,'human-only':0,'not-assessed':0,
    judged:3,humanReviewed:2,bothReviewed:2,needsSecondReview:1,declaredProviderRequestIds:0,
  });
  assert.equal(report.rows[2].human,null);
  assert.equal(report.rows[3].judge,null);
  assert.equal(JSON.stringify(report).includes('虚构年报'),false);
  assert.equal(JSON.stringify(report).includes('净值为 1.80 元'),false);
});

test('binds exact answer/source UTF-8 bytes, including line endings', () => {
  const f=makeFixture();
  assert.equal(bindInputs(f.plan,f.planSha256,f.originals).plannedItems,4);
  const changed=structuredClone(f);
  changed.originals.items[0].answer=changed.originals.items[0].answer.trim();
  assert.throws(()=>run(changed),/^Error: ORIGINAL_ANSWER_DIGEST$/);
  f.originals.items[0].sources[0].text=f.originals.items[0].sources[0].text.replace('\r\n','\n');
  assert.throws(()=>run(f),/^Error: ORIGINAL_SOURCE_DIGEST$/);
});

test('rejects cross-plan decisions and mixtures of synthetic and operator material', () => {
  const f=makeFixture();
  f.judgments.planSha256=hash('different plan bytes');
  assert.throws(()=>run(f),/^Error: JUDGMENTS_BINDING$/);
  f.judgments.planSha256=f.planSha256;
  f.reviews.sourceType='operator-capture';
  assert.throws(()=>run(f),/^Error: REVIEWS_BINDING$/);
  f.reviews.sourceType='synthetic-fixture';
  f.reviews.planSha256=hash('another pending review');
  assert.throws(()=>run(f),/^Error: REVIEWS_BINDING$/);
});

test('rejects duplicate, unplanned and detached rows and unknown evidence IDs', () => {
  const f=makeFixture();
  const cases=[
    x=>x.judgments.items.push(x.judgments.items[0]),
    x=>x.reviews.items[0].itemId='outside-1',
    x=>x.judgments.items[0].itemId='case-d',
    x=>x.reviews.items[0].evidenceIds=['foreign-source'],
    x=>x.reviews.items[0].evidenceIds=['filing-1','filing-1'],
  ];
  const codes=['JUDGE_ITEM_ID','DECISION_OUTSIDE_PLAN','DECISION_WITHOUT_ORIGINAL',
    'DECISION_EVIDENCE_REFERENCE','DECISION_EVIDENCE_REFERENCE'];
  cases.forEach((mutate,i)=>{
    const x=structuredClone(f);mutate(x);
    assert.throws(()=>run(x),new RegExp('^Error: '+codes[i]+'$'));
  });
});

test('human-only and completely missing decisions do not become judge failures or agreement', () => {
  const f=makeFixture();
  f.judgments.items=[];
  const report=run(f);
  assert.equal(report.summary['human-only'],2);
  assert.equal(report.summary['not-assessed'],1);
  assert.equal(report.summary.bothReviewed,0);
  assert.deepEqual(report.disagreements,[]);
});

test('a request ID is optional, stays a declaration, and is forbidden in synthetic input', () => {
  const f=makeFixture();
  f.judgments.items[0].providerRequestId='fake-declaration';
  assert.throws(()=>run(f),/^Error: DECISION_ATTRIBUTION$/);
  const operatorShape=makeFixture('operator-capture'); // test only, no real provider invocation
  operatorShape.judgments.items[0].providerRequestId='local-test-only';
  const out=run(operatorShape);
  assert.equal(out.summary.declaredProviderRequestIds,1);
  assert.equal(out.rows[0].judge.providerRequestId,'local-test-only');
  assert.equal(out.advisoryOnly,true);
  assert.equal(Object.hasOwn(out,'providerRequestsVerified'),false);
});

test('multiple planned criteria may share one frozen original but may not reuse a case and criterion', () => {
  const f=makeFixture();
  const duplicate = {...f.plan.items[0],itemId:'case-a-second'};
  const raw = {...f.originals.items[0],itemId:duplicate.itemId};
  f.plan.items.push(duplicate);f.originals.items.push(raw);
  assert.throws(()=>run(f),/^Error: DUPLICATE_CASE_CRITERION$/);
  duplicate.criterionId='other';
  assert.equal(run(f).binding.plannedCases,4);
  duplicate.runId='swapped-run';
  assert.throws(()=>run(f),/^Error: CASE_ANSWER_BINDING$/);
});

test('a Run can support several criteria of one original but cannot serve two cases',()=>{
  const f=makeFixture();
  const [a,b]=f.plan.items;
  b.runId=a.runId;
  const bind=()=>bindInputs(f.plan,hash(JSON.stringify(f.plan)),f.originals);
  assert.throws(bind,/RUN_CASE_BINDING/);
  b.caseId=a.caseId;
  b.criterionId='second-check';
  b.answerSha256=a.answerSha256;
  f.originals.items[1].answer=f.originals.items[0].answer;
  assert.doesNotThrow(bind);
});
