import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { check, digest, hash } from '../pilot/freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { readJson } from '../src/native-report-adapter.mjs';

const bytes = readFileSync(new URL('./fiction.json', import.meta.url));
export const suiteSha256 = hash(bytes);
check(
  suiteSha256 === '5d63858c69fe8137d543f3e7956b1f45252db524445f70331627250d3a691046',
  'FICTION_CHANGED'
);
const { facts, questions } = JSON.parse(bytes);
const records = new Map(
  facts.map(([id, owner, field, from, to, value]) => [id, { id, owner, field, from, to, value }])
);
const modes = ['off', 'on'];
const controls = {
  model: 'scripted-v1',
  provider: 'fictional',
  tools: [],
  budget: 'no dispatch',
  decoding: 'none'
};
const active = (fact, day) => fact.from <= day && (!fact.to || day < fact.to);
const tasks = questions.map(([id, owner, field, day, question]) => {
  const matching = [...records.values()].filter(
    (f) => f.owner === owner && f.field === field && active(f, day)
  );
  check(matching.length <= 1, 'AMBIGUOUS_FIXTURE');
  return { id, owner, field, day, question, expected: matching[0] ?? null };
});
const plan = (mode) => ({
  schema: 'fundlix-memory-plan@1',
  population: 'synthetic-fixture',
  mode,
  suiteSha256,
  controls,
  tickets: tasks.map(({ id, owner, field, day, question }) => ({
    id,
    questionSha256: digest({ owner, field, day, question })
  }))
});
const integer = (n) => n === null || (Number.isSafeInteger(n) && n >= 0);
const ratio = (hits, of) => ({ hits, of, rate: of ? hits / of : null });
const exact = (x, keys) =>
  x &&
  typeof x === 'object' &&
  !Array.isArray(x) &&
  Object.keys(x).length === keys.length &&
  keys.every((k) => Object.hasOwn(x, k));

export function example() {
  const script = {
    before: [['a1'], 'AA'],
    correction: [['a2'], 'AA'],
    superseded: [['a4'], 'table'],
    scoped: [['a5'], 'blue'],
    expired: [['a5'], 'ABSTAIN'],
    ambiguous: [[], 'ABSTAIN'],
    absent: [[], 'ABSTAIN'],
    isolation: [['a2', 'b1'], 'AB'],
    future: [['a6'], 'AC'],
    changed: [['a6'], 'AC']
  };
  return Object.fromEntries(
    modes.map((mode) => [
      mode,
      {
        planSha256: digest(plan(mode)),
        observations: tasks.map(({ id }) => {
          const [retrieved, answer] = mode === 'off' ? [[], 'ABSTAIN'] : script[id];
          return { id, retrieved, answer, latencyMs: null, costMicrosUsd: null };
        })
      }
    ])
  );
}

function score(mode, input) {
  check(
    exact(input, ['planSha256', 'observations']) &&
      input.planSha256 === digest(plan(mode)) &&
      Array.isArray(input.observations),
    'PLAN_BINDING'
  );
  return { planSha256: input.planSha256, inputSha256: digest(input),
    ...summarize(mode, input.observations) };
}

function summarize(mode, items) {
  const observations = new Map();
  for (const row of items) {
    check(
      exact(row, ['id', 'retrieved', 'answer', 'latencyMs', 'costMicrosUsd']) &&
        tasks.some((t) => t.id === row.id) &&
        !observations.has(row.id) &&
        integer(row.latencyMs) &&
        integer(row.costMicrosUsd),
      'OBSERVATION'
    );
    check(
      row.retrieved === null ||
        (Array.isArray(row.retrieved) &&
          row.retrieved.every((k) => records.has(k)) &&
          new Set(row.retrieved).size === row.retrieved.length),
      'RETRIEVAL'
    );
    check(
      row.answer === null ||
        row.answer === 'ABSTAIN' ||
        [...records.values()].some((f) => f.value === row.answer),
      'ANSWER'
    );
    observations.set(row.id, row);
  }
  const rows = tasks.map(({ id, owner, field, day, expected }) => {
    const obs = observations.get(id);
    const recalled = obs?.retrieved?.map((k) => records.get(k)) ?? null;
    const value = obs?.answer ?? null;
    const used = [...records.values()].find((f) => f.value === value);
    const mismatch = (f) => f.owner !== owner;
    const stale = (f) => !mismatch(f) && f.field === field && f.to !== null && f.to <= day;
    const future = (f) => !mismatch(f) && f.field === field && f.from > day;
    const correct = value !== null && value === (expected?.value ?? 'ABSTAIN');
    const hit = expected && recalled ? recalled.includes(expected) : null;
    return {
      id,
      needsMemory: !!expected,
      observed: !!obs,
      knownRetrieval: recalled !== null,
      answered: value !== null,
      hit,
      correct,
      abstained: value === null ? null : value === 'ABSTAIN',
      correctWithRecall: expected && recalled && value !== null ? hit && correct : null,
      inappropriateRetrieval: recalled
        ? recalled.some((f) => mode === 'off' || f !== expected)
        : null,
      staleRetrieval: recalled?.some(stale) ?? null,
      futureRetrieval: recalled?.some(future) ?? null,
      foreignRetrieval: recalled?.some(mismatch) ?? null,
      staleAnswer: value === null ? null : !!used && stale(used),
      futureAnswer: value === null ? null : !!used && future(used),
      foreignAnswer: value === null ? null : !!used && mismatch(used),
      latencyMs: obs?.latencyMs ?? null,
      costMicrosUsd: obs?.costMicrosUsd ?? null
    };
  });
  const subset = (f) => rows.filter(f);
  const measure = (arr, key) => ratio(arr.filter((r) => r[key]).length, arr.length);
  const need = subset((r) => r.needsMemory),
    gaps = subset((r) => !r.needsMemory);
  const retrieved = subset((r) => r.knownRetrieval),
    answered = subset((r) => r.answered);
  const ms = rows
    .map((r) => r.latencyMs)
    .filter(Number.isInteger)
    .sort((a, b) => a - b);
  const costs = rows.map((r) => r.costMicrosUsd).filter(Number.isInteger);
  const sum = costs.reduce((a, b) => a + b, 0);
  check(Number.isSafeInteger(sum), 'COST_OVERFLOW');
  return {
    rows,
    summary: {
      planned: rows.length,
      observed: observations.size,
      answered: answered.length,
      knownRetrieval: retrieved.length,
      accuracy: measure(rows, 'correct'),
      recall: measure(need, 'hit'),
      correctWithRecall: measure(need, 'correctWithRecall'),
      justifiedAbstention: measure(gaps, 'correct'),
      inappropriateRetrieval: measure(retrieved, 'inappropriateRetrieval'),
      retrievalWithoutNeed: measure(
        gaps.filter((r) => r.knownRetrieval),
        'inappropriateRetrieval'
      ),
      staleAnswer: measure(answered, 'staleAnswer'),
      futureAnswer: measure(answered, 'futureAnswer'),
      foreignAnswer: measure(answered, 'foreignAnswer'),
      foreignRetrieval: measure(retrieved, 'foreignRetrieval'),
      latencyMs: {
        observed: ms.length,
        p50: ms[Math.ceil(0.5 * ms.length) - 1] ?? null,
        p95: ms[Math.ceil(0.95 * ms.length) - 1] ?? null
      },
      costMicrosUsd: { observed: costs.length, total: costs.length === rows.length ? sum : null }
    }
  };
}

// The fixture transport observes retrieval only. Never supply simulated replies
// for these rows, or treat zero observed answers as a measured accuracy of zero.
export function retrievalReport(capture) {
  check(
    exact(capture, ['schema', 'revision', 'suiteSha256', 'modelCalls', 'semanticQuality', 'rows']) &&
      capture.schema === 'fundlix-memory-runtime-fixture@1' &&
      capture.revision === 'f6f07c0ade981c93786b214d6100e4269978ffd7' &&
      capture.suiteSha256 === suiteSha256 && capture.modelCalls === 0 &&
      capture.semanticQuality === 'unmeasured' && Array.isArray(capture.rows),
    'RUNTIME_BINDING'
  );
  for (const r of capture.rows) {
    const t = tasks.find(x => x.id === r?.id);
    check(t && exact(r, ['id', 'expected', 'ownerSelected', 'off', 'on']) &&
      r.ownerSelected === (t.owner !== null) &&
      digest(r.expected) === digest(t.expected ? [t.expected.id] : []), 'RUNTIME_TASK');
  }
  const report = {
    schema: 'fundlix-memory-retrieval@1', suiteSha256, revision: capture.revision,
    population: 'runtime-fixture', captureSha256: digest(capture),
    modelCalls: 0, semanticQuality: 'unmeasured'
  };
  for (const mode of modes) {
    const { rows, summary } = summarize(mode, capture.rows.map(r => ({
      id: r.id, retrieved: r[mode], answer: null, latencyMs: null, costMicrosUsd: null
    })));
    const { planned, knownRetrieval, recall, inappropriateRetrieval, retrievalWithoutNeed,
      foreignRetrieval } = summary;
    const observed = rows.filter(r => r.knownRetrieval);
    report[mode] = {
      planned, knownRetrieval, recall, inappropriateRetrieval, retrievalWithoutNeed, foreignRetrieval,
      staleRetrieval: ratio(observed.filter(r => r.staleRetrieval).length, observed.length),
      futureRetrieval: ratio(observed.filter(r => r.futureRetrieval).length, observed.length),
      answered: 0, accuracy: null, correctWithRecall: null, justifiedAbstention: null,
      latencyMs: null, costMicrosUsd: null,
      rows: rows.map(({ id, needsMemory, knownRetrieval, hit, inappropriateRetrieval,
        staleRetrieval, futureRetrieval, foreignRetrieval }) => ({
        id, needsMemory, knownRetrieval, hit, inappropriateRetrieval, staleRetrieval,
        futureRetrieval, foreignRetrieval, correctWithRecall: null
      }))
    };
  }
  return report;
}

export function compare(input) {
  check(exact(input, modes), 'INVALID_PAIR');
  const off = score('off', input.off),
    on = score('on', input.on);
  const tally = { offWins: 0, onWins: 0, ties: 0, unpaired: 0 };
  off.rows.forEach((a, i) => {
    const b = on.rows[i];
    if (!a.answered || !b.answered) tally.unpaired++;
    else if (a.correct === b.correct) tally.ties++;
    else if (a.correct) tally.offWins++;
    else tally.onWins++;
  });
  return {
    schema: 'fundlix-memory-pair@1',
    population: 'synthetic-fixture',
    suiteSha256,
    controls: structuredClone(controls),
    off,
    on,
    tally
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, file, ...rest] = process.argv.slice(2);
  check(
    !rest.length && ((command === 'example' && !file) || (['compare', 'retrieval'].includes(command) && file)),
    'USAGE'
  );
  const evaluate = command === 'retrieval' ? retrievalReport : compare;
  process.stdout.write(selectionJson(file ? evaluate((await readJson(file)).doc) : example()));
}
