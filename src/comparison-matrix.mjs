// Plan declared comparisons on one frozen case set. Never run an Agent or resolve a model alias.
import { createHash } from 'node:crypto';
import { selectionJson, verifySelection } from './frozen-selection.mjs';

const object = x => x !== null && typeof x === 'object' && !Array.isArray(x);
const shape = (x, keys) => object(x) && Object.keys(x).length === keys.length &&
  keys.every(k => Object.hasOwn(x, k));
const slug = x => typeof x === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(x);
export function modelId(x) {
  if (typeof x !== 'string') return false;
  const [provider, ...parts] = x.split('/');
  const depth = ['openrouter', 'siliconflow', 'groq'].includes(provider) ? 2 : 1;
  return /^[a-z0-9][a-z0-9.-]{0,31}$/.test(provider) && parts.length >= 1 && parts.length <= depth &&
    parts.every(part => /^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$/.test(part) &&
      !/^(?:auto|default|latest)$/i.test(part));
}
const compare = (x, y) => x < y ? -1 : x > y ? 1 : 0;
const require = (ok, code) => { if (!ok) throw Error(code); };

export function planMatrix(book, selection, config) {
  const cases = verifySelection(selection, book);
  require(shape(config, ['schema', 'candidates']) && config.schema === 'fundlix-eval-matrix-config@1' &&
    Array.isArray(config.candidates) && config.candidates.length >= 2 && config.candidates.length <= 16,
  'INVALID_MATRIX_CONFIG');
  const ids = new Set(), combinations = new Set();
  const candidates = config.candidates.map(row => {
    require(shape(row, ['id', 'agent', 'model']) && slug(row.id) && slug(row.agent) && modelId(row.model),
      'INVALID_MATRIX_CANDIDATE');
    require(!ids.has(row.id), 'DUPLICATE_MATRIX_CANDIDATE');
    const key = JSON.stringify([row.agent, row.model]);
    require(!combinations.has(key), 'DUPLICATE_MATRIX_COMBINATION');
    ids.add(row.id);
    combinations.add(key);
    return { id: row.id, agent: row.agent, model: row.model, runPrefix: row.id };
  }).sort((a, b) => compare(a.id, b.id));

  const comparisons = [], excluded = [], paired = new Set();
  for (let i = 0; i < candidates.length; i++) {
    for (const b of candidates.slice(i + 1)) {
      const a = candidates[i];
      const endpoints = { left: a.id, right: b.id };
      if (a.agent !== b.agent && a.model !== b.model) {
        excluded.push({ ...endpoints, reason: 'agent-and-model-both-differ' });
      } else {
        comparisons.push({ ...endpoints, factor: a.agent === b.agent ? 'model' : 'agent' });
        paired.add(a.id);
        paired.add(b.id);
      }
    }
  }
  return {
    schema: 'fundlix-eval-matrix-plan@1', state: 'planned-only',
    selectionSha256: createHash('sha256').update(selectionJson(selection)).digest('hex'),
    rubricVersion: selection.rubricVersion,
    caseIds: cases.map(c => c.id), candidates, comparisons, excluded,
    unpaired: candidates.filter(c => !paired.has(c.id)).map(c => c.id),
    plannedResultSlots: candidates.length * cases.length
  };
}

export function matrixMarkdown(plan) {
  return [
    '# Agent × model experiment plan', '',
    '**Planned only.** No Agent or model was run. The operator must verify actual model, context, and permissions before interpreting a score difference.', '',
    `Frozen questions: **${plan.caseIds.length}** · Declared candidates: **${plan.candidates.length}** · Planned answer slots: **${plan.plannedResultSlots}**`, '',
    `Selection: \`${plan.selectionSha256}\``, '',
    '## Candidates', '', '| Run prefix | Agent | Model |', '| --- | --- | --- |',
    ...plan.candidates.map(c => `| ${c.runPrefix} | ${c.agent} | ${c.model} |`), '',
    '## Planned single-factor comparisons', '', '| Left | Right | Changed factor |', '| --- | --- | --- |',
    ...(plan.comparisons.length ? plan.comparisons.map(c => `| ${c.left} | ${c.right} | ${c.factor} |`) : ['| — | — | None |']), '',
    '## Not eligible for single-factor comparison', '',
    ...(plan.excluded.length ? plan.excluded.map(c => `- ${c.left} ↔ ${c.right}: both Agent and model differ.`) : ['- None.']),
    ...(plan.unpaired.length ? ['', `Candidates with no eligible peer: ${plan.unpaired.join(', ')}.`] : []), ''
  ].join('\n');
}
