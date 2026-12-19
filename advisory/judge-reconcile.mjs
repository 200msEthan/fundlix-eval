import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readJson } from '../src/native-report-adapter.mjs';

const schema = Object.freeze({
  plan: 'fundlix-eval-advisory-plan@1',
  originals: 'fundlix-eval-advisory-originals@1',
  judgments: 'fundlix-eval-advisory-judgments@1',
  reviews: 'fundlix-eval-advisory-reviews@1',
});
const verdicts = ['supported', 'contradicted', 'unsupported', 'indeterminate'];
const sourceTypes = ['synthetic-fixture', 'operator-capture'];
const id = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(x);
const revision = x => typeof x === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(x);
const sha = x => typeof x === 'string' && /^[a-f0-9]{64}$/.test(x);
const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const shape = (x, keys) => object(x) && Object.keys(x).length === keys.length && keys.every(k => Object.hasOwn(x, k));
const list = (x, limit = 200) => Array.isArray(x) && x.length <= limit;
const string = (x, max) => typeof x === 'string' && x.length <= max && x.trim().length > 0 &&
  x.isWellFormed() && !x.includes('\0');
const hash = x => createHash('sha256').update(x, 'utf8').digest('hex');
const require = (condition, code) => { if (!condition) throw new Error(code); };

function keyed(items, field, code) {
  const m = new Map();
  for (const x of items) {
    require(object(x) && id(x[field]) && !m.has(x[field]), code);
    m.set(x[field], x);
  }
  return m;
}

// The CLI passes readJson's digest of the exact saved plan bytes. This is
// byte binding, never authentication of the operator or the claimed provider.
export function bindInputs(plan, planSha256, originals) {
  require(shape(plan, ['schema','sourceType','judge','items']) && plan.schema === schema.plan &&
    sourceTypes.includes(plan.sourceType) && sha(planSha256) && list(plan.items) && plan.items.length > 0,
    'PLAN_SHAPE');
  require(shape(plan.judge, ['modelRevision','promptSha256','rubricSha256']) && revision(plan.judge.modelRevision) &&
    sha(plan.judge.promptSha256) && sha(plan.judge.rubricSha256), 'JUDGE_CONFIGURATION');
  const items = keyed(plan.items, 'itemId', 'PLAN_ITEM_ID');
  require(shape(originals, ['schema','sourceType','items']) && originals.schema === schema.originals &&
    originals.sourceType === plan.sourceType && list(originals.items), 'ORIGINALS_SHAPE_OR_SOURCE');
  const raw = keyed(originals.items, 'itemId', 'ORIGINAL_ITEM_ID');
  require(raw.size === items.size, 'ORIGINAL_ITEM_SET');
  const caseCriteria = new Set();
  const caseRuns = new Map(), runCases = new Map();
  for (const [itemId, binding] of items) {
    require(shape(binding, ['itemId','caseId','caseVersion','criterionId','runId','risk','answerSha256','sources']) &&
      [binding.caseId,binding.caseVersion,binding.criterionId,binding.runId].every(id) &&
      ['standard','high'].includes(binding.risk) && (binding.answerSha256 === null || sha(binding.answerSha256)) &&
      list(binding.sources, 20), 'PLAN_ITEM_SHAPE');
    const caseKey = JSON.stringify([binding.caseId,binding.criterionId]);
    require(!caseCriteria.has(caseKey), 'DUPLICATE_CASE_CRITERION');
    caseCriteria.add(caseKey);
    const caseRun = JSON.stringify([binding.caseVersion,binding.runId,binding.answerSha256]);
    require(!caseRuns.has(binding.caseId) || caseRuns.get(binding.caseId) === caseRun, 'CASE_ANSWER_BINDING');
    require(!runCases.has(binding.runId) || runCases.get(binding.runId) === binding.caseId, 'RUN_CASE_BINDING');
    runCases.set(binding.runId, binding.caseId);
    caseRuns.set(binding.caseId, caseRun);
    const input = raw.get(itemId);
    require(shape(input, ['itemId','answer','sources']) && list(input.sources, 20), 'ORIGINAL_ITEM_SET');
    require(binding.answerSha256 === null ? input.answer === null :
      string(input.answer, 50_000) && hash(input.answer) === binding.answerSha256, 'ORIGINAL_ANSWER_DIGEST');
    const expected = keyed(binding.sources, 'sourceId', 'PLAN_SOURCE_ID');
    const actual = keyed(input.sources, 'sourceId', 'ORIGINAL_SOURCE_ID');
    require(expected.size === actual.size, 'ORIGINAL_SOURCE_SET');
    for (const [sourceId, e] of expected) {
      const a = actual.get(sourceId);
      require(shape(e, ['sourceId','sha256']) && sha(e.sha256) && shape(a, ['sourceId','text']) &&
        string(a.text, 50_000) && hash(a.text) === e.sha256, 'ORIGINAL_SOURCE_DIGEST');
    }
  }
  return { planSha256, sourceType: plan.sourceType, plannedCases: caseRuns.size,
    plannedItems: items.size, itemsWithOriginalAnswer: plan.items.filter(x => x.answerSha256 !== null).length };
}

function checkDecision(row, binding, kind, sourceType) {
  const common = ['itemId','verdict','reason','evidenceIds'];
  const role = kind === 'judge' ? 'providerRequestId' : 'reviewerId';
  require(shape(row, [...common, role]) && verdicts.includes(row.verdict) &&
    string(row.reason, 500) && list(row.evidenceIds, 20), 'DECISION_SHAPE');
  require(kind === 'judge' ? row.providerRequestId === null ||
    (sourceType === 'operator-capture' && id(row.providerRequestId)) : id(row.reviewerId), 'DECISION_ATTRIBUTION');
  require(binding.answerSha256 !== null, 'DECISION_WITHOUT_ORIGINAL');
  const allowed = new Set(binding.sources.map(s => s.sourceId));
  require(row.evidenceIds.every(x => id(x) && allowed.has(x)) && new Set(row.evidenceIds).size === row.evidenceIds.length,
    'DECISION_EVIDENCE_REFERENCE');
}

export function reconcile(plan, planSha256, originals, judgments, reviews) {
  const binding = bindInputs(plan, planSha256, originals);
  require(shape(judgments, ['schema','sourceType','planSha256','items']) && judgments.schema === schema.judgments &&
    judgments.sourceType === plan.sourceType && judgments.planSha256 === planSha256 && list(judgments.items), 'JUDGMENTS_BINDING');
  require(shape(reviews, ['schema','sourceType','planSha256','items']) && reviews.schema === schema.reviews &&
    reviews.sourceType === plan.sourceType && reviews.planSha256 === planSha256 && list(reviews.items), 'REVIEWS_BINDING');
  const judges = keyed(judgments.items, 'itemId', 'JUDGE_ITEM_ID');
  const humans = keyed(reviews.items, 'itemId', 'REVIEW_ITEM_ID');
  const itemIds = new Set(plan.items.map(x => x.itemId));
  require([...judges.keys(), ...humans.keys()].every(x => itemIds.has(x)), 'DECISION_OUTSIDE_PLAN');
  const rows = plan.items.map(item => {
    const j = judges.get(item.itemId), h = humans.get(item.itemId);
    if (j) checkDecision(j, item, 'judge', plan.sourceType);
    if (h) checkDecision(h, item, 'review', plan.sourceType);
    const comparison = item.answerSha256 === null ? 'no-original' : j && h
      ? j.verdict === h.verdict ? 'agree' : 'disagree' : j ? 'awaiting-human' : h ? 'human-only' : 'not-assessed';
    const secondReviewReasons = item.answerSha256 === null ? [] : [
      ...(item.risk === 'high' ? ['HIGH_RISK'] : []),
      ...(comparison === 'disagree' ? ['DISAGREEMENT'] : []),
    ];
    return { itemId: item.itemId, caseId: item.caseId, criterionId: item.criterionId, risk: item.risk,
      comparison, judge: j ?? null, human: h ?? null, secondReviewReasons };
  });
  const status = Object.fromEntries(['no-original','agree','disagree','awaiting-human','human-only','not-assessed']
    .map(s => [s, rows.filter(r => r.comparison === s).length]));
  return { schema: 'fundlix-eval-advisory-reconciliation@1', advisoryOnly: true, binding, judgeConfiguration: plan.judge,
    summary: { ...status, judged: judges.size, humanReviewed: humans.size,
      bothReviewed: status.agree + status.disagree, needsSecondReview: rows.filter(r => r.secondReviewReasons.length).length,
      declaredProviderRequestIds: rows.filter(r => r.judge?.providerRequestId != null).length },
    disagreements: rows.filter(r => r.comparison === 'disagree').map(r => r.itemId),
    rows };
}

async function main(args) {
  const [mode, ...files] = args;
  require((mode === 'bind' && files.length === 2) || (mode === 'compare' && files.length === 4), 'USAGE');
  const [p, o, j, h] = await Promise.all(files.map(readJson));
  const result = mode === 'bind' ? bindInputs(p.doc, p.sha256, o.doc) : reconcile(p.doc, p.sha256, o.doc, j.doc, h.doc);
  process.stdout.write(JSON.stringify(result, null, 2) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    const code = typeof error?.message === 'string' && /^[A-Z_]+$/.test(error.message) ? error.message : 'INVALID_OR_UNREADABLE_INPUT';
    const help = code !== 'USAGE' ? '' : '\n  node advisory/judge-reconcile.mjs bind PLAN.json ORIGINALS.json'
      + '\n  node advisory/judge-reconcile.mjs compare PLAN.json ORIGINALS.json JUDGMENTS.json REVIEWS.json';
    process.stderr.write('Advisory Eval: ' + code + help + '\n');
    process.exitCode = 1;
  });
}
