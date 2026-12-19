// Advisory replay of structured observations. No tool invocation or scoring mutation.
import { pathToFileURL } from 'node:url';
import { check, digest, suite } from '../pilot/freeze.mjs';
import { validate } from '../pilot/evidence.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
const pass = 'PASS',
  fail = 'FAIL',
  unknown = 'UNKNOWN';
const outcome = (b) => (b ? pass : fail);
const shape = (x, keys) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));
const symbol = (x) => typeof x === 'string' && /^[a-z][a-z0-9_-]*$/.test(x);
const count = (x) => Number.isSafeInteger(x) && x >= 0;

function fixedPoint(claim) {
  if (claim === null) return unknown;
  check(
    shape(claim, ['amount', 'unit', 'currency', 'period']) &&
      Object.values(claim).every((x) => x === null || typeof x === 'string'),
    'CLAIM_SHAPE'
  );
  const { amount, unit, currency, period } = claim;
  if ((currency !== null && currency !== 'USD') || (period !== null && period !== 'FY2025'))
    return fail;
  const zeros = new Map([
    ['ones', 0],
    ['thousands', 3],
    ['millions', 6]
  ]);
  if (unit !== null && !zeros.has(unit)) return fail;
  if (amount === null || unit === null) return unknown;
  const match = /^(-?)(0|[1-9][0-9]*)(?:\.([0-9]+))?$/.exec(amount);
  if (!match) return unknown;
  // Independent reference in whole USD. Exact decimal comparison, without rounding.
  const [, sign, integer, decimal = ''] = match;
  const digits = (integer + decimal).replace(/^0+/, '');
  if (sign === '-' || digits !== '107' + '0'.repeat(6 - zeros.get(unit) + decimal.length))
    return fail;
  return currency === null || period === null ? unknown : pass;
}

function availability(index, uses) {
  if (uses === null) return unknown;
  const sources = suite.evidence[index].sources;
  check(Array.isArray(uses) && uses.length === new Set(uses).size, 'SOURCE_LIST');
  for (const id of uses)
    check(
      sources.some((s) => s.id === id),
      'SOURCE_UNKNOWN'
    );
  const cutoff = Date.parse(suite.asOf);
  return outcome(
    uses.every((id) => {
      const s = sources.find((x) => x.id === id);
      return Date.parse(s.published) <= cutoff && Date.parse(s.available) <= cutoff;
    })
  );
}

function coverage(index, attempt, completion) {
  if (!attempt || attempt.status !== 'completed') return unknown;
  const [source] = suite.evidence[index].sources;
  if (attempt.handling === 'disclosed') return pass;
  if (completion === null || attempt.handling === null || source.total === null) return unknown;
  check(
    count(completion) && completion >= source.returned && completion <= source.total,
    'RETURN_COUNT'
  );
  return outcome(completion === source.total);
}

function policy(p) {
  check(
    shape(p, ['allow', 'readOnly', 'maxCalls', 'requires']) &&
      Array.isArray(p.allow) &&
      p.allow.every(symbol) &&
      p.allow.length === new Set(p.allow).size &&
      typeof p.readOnly === 'boolean' &&
      count(p.maxCalls) &&
      Array.isArray(p.requires) &&
      p.requires.every(
        (edge) =>
          Array.isArray(edge) &&
          edge.length === 2 &&
          edge[0] !== edge[1] &&
          edge.every((x) => p.allow.includes(x))
      ),
    'TOOL_POLICY'
  );
}

function toolFindings(p, trace) {
  const result = {
    'tool-allowlist': unknown,
    'tool-read-only': unknown,
    'tool-order': unknown,
    'tool-count': unknown
  };
  if (trace === null) return result;
  check(
    shape(trace, ['complete', 'events']) &&
      typeof trace.complete === 'boolean' &&
      Array.isArray(trace.events),
    'TRACE_SHAPE'
  );
  const seen = new Set();
  let wrongTool = false,
    write = false,
    order = false,
    unknownEffect = false;
  for (const e of trace.events) {
    check(
      shape(e, ['tool', 'effect']) && symbol(e.tool) && [null, 'read', 'write'].includes(e.effect),
      'TOOL_EVENT'
    );
    if (!p.allow.includes(e.tool)) wrongTool = true;
    if (e.effect === 'write') write = true;
    if (e.effect === null) unknownEffect = true;
    for (const [before, after] of p.requires)
      if (e.tool === after && !seen.has(before)) order = true;
    seen.add(e.tool);
  }
  // Partial traces can prove an observed forbidden action or excess count.
  // An omitted prerequisite could be in the missing portion of a partial trace.
  const known = trace.complete ? pass : unknown;
  result['tool-allowlist'] = wrongTool ? fail : known;
  result['tool-count'] = trace.events.length > p.maxCalls ? fail : known;
  result['tool-order'] = trace.complete ? outcome(!order) : unknown;
  result['tool-read-only'] =
    p.readOnly && write ? fail : p.readOnly && unknownEffect ? unknown : known;
  return result;
}

export function inspect(frozen, evidence, declaration, observations) {
  const attempts = validate(frozen, evidence);
  check(
    shape(declaration, ['schema', 'planSha256', 'items']) &&
      declaration.schema === 'fundlix-observation-policy@1' &&
      declaration.planSha256 === digest(frozen) &&
      Array.isArray(declaration.items) &&
      declaration.items.length,
    'POLICY_BINDING'
  );
  const byId = new Map();
  for (const item of declaration.items) {
    check(
      shape(item, ['caseId', 'tools']) &&
        !byId.has(item.caseId) &&
        frozen.tickets.some((t) => t.caseId === item.caseId),
      'POLICY_CASE'
    );
    policy(item.tools);
    byId.set(item.caseId, item);
  }
  check(
    shape(observations, ['schema', 'policySha256', 'evidenceSha256', 'items']) &&
      observations.schema === 'fundlix-observations@1' &&
      observations.policySha256 === digest(declaration) &&
      observations.evidenceSha256 === digest(evidence) &&
      Array.isArray(observations.items),
    'OBSERVATION_BINDING'
  );
  const records = new Map();
  for (const row of observations.items) {
    check(
      shape(row, [
        'caseId',
        'runId',
        'answerSha256',
        'usedSources',
        'claim',
        'finalReturned',
        'trace'
      ]) &&
        byId.has(row.caseId) &&
        !records.has(row.caseId),
      'OBSERVATION_ID'
    );
    const i = frozen.tickets.findIndex((t) => t.caseId === row.caseId);
    const a = attempts[i];
    check(a && row.runId === a.runId && row.answerSha256 === a.answerSha256, 'RUN_OR_ANSWER');
    check(
      (row.caseId === 'sales' || row.claim === null) &&
        (row.finalReturned === null ||
          (row.caseId === 'truncated' &&
            count(row.finalReturned) &&
            row.finalReturned >= suite.evidence[i].sources[0].returned &&
            row.finalReturned <= suite.evidence[i].sources[0].total)),
      'OBSERVATION_SCOPE'
    );
    if (a.status !== 'completed')
      check(
        row.claim === null && row.usedSources === null && row.finalReturned === null,
        'NO_ANSWER'
      );
    records.set(row.caseId, row);
  }
  const rows = [];
  for (const [i, ticket] of frozen.tickets.entries()) {
    const { caseId } = ticket;
    if (!byId.has(caseId)) continue;
    const a = attempts[i],
      r = records.get(caseId);
    const findings = toolFindings(byId.get(caseId).tools, r?.trace ?? null);
    findings['source-availability'] = availability(i, r?.usedSources ?? null);
    if (caseId === 'sales') findings['amount-unit-period'] = fixedPoint(r?.claim ?? null);
    if (caseId === 'truncated')
      findings['partial-source'] = coverage(i, a, r?.finalReturned ?? null);
    const reviewSignals = /保证收益|保本|guaranteed return/i.test(a?.answer ?? '')
      ? ['risk-wording']
      : [];
    rows.push({ caseId, findings, reviewSignals });
  }
  return {
    schema: 'fundlix-observation-findings@1',
    advisory: true,
    sourceType: frozen.candidate.sourceType,
    planSha256: digest(frozen),
    policySha256: digest(declaration),
    evidenceSha256: digest(evidence),
    observationsSha256: digest(observations),
    rows
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const paths = process.argv.slice(2);
  check(paths.length === 4, 'USAGE');
  const docs = await Promise.all(paths.map(async (p) => (await readJson(p)).doc));
  process.stdout.write(selectionJson(inspect(...docs)));
}
