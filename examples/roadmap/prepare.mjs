// Local-only projection. Never infer a candidate, changed paths or dispatch permission.
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { questions } from '../../src/evaluate.mjs';
import { freezeSelection, selectionJson, verifySelection } from '../../src/frozen-selection.mjs';

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
const [dir, seed, ...focus] = process.argv.slice(2);
const extra = read('./fundlix-2.0-v1.json').cases;
const ids = extra.map(c => c.id);
if (!dir || !seed || focus.length !== 4 || new Set(focus).size !== 4 || !focus.every(id => ids.includes(id))) {
  throw Error('Expected NEW_DIR SEED and four distinct Fundlix 2.0 case IDs');
}

const bank = read('../native/v1.4-cli-cases-v2.json');
bank.cases.push(...extra);
const fixed = ['lantern-envelope', 'asof-stale', 'missing-holdings'];
const poolCaseIds = ids.filter(id => !focus.includes(id));
const selection = freezeSelection(bank, {
  schema: 'fundlix-eval-strata@1',
  strata: [
    { id: 'fixed', count: 3, candidates: fixed },
    { id: 'seeded', count: 3, candidates: poolCaseIds },
    { id: 'changes', count: 4, candidates: focus }
  ]
}, seed);
const chosen = new Map(verifySelection(selection, bank).map(c => [c.id, c]));
const draw = id => selection.strata.find(row => row.id === id).selected;
// Preserve the native planner's dispatch order, including its original fixed order.
const order = [...fixed, ...draw('seeded'), ...draw('changes')];
const book = { schema: bank.schema, cases: order.map(id => chosen.get(id)) };
const review = read('./review-2.0-v1.json').map(({ id, prompt }) => ({ id, prompt }));

mkdirSync(dir, { mode: 0o700 });
function save(name, value) {
  writeFileSync(join(dir, name), JSON.stringify(value) + '\n', { flag: 'wx', mode: 0o600 });
}
save('bank.json', bank);
save('changes.json', extra);
save('pool.json', { poolVersion: 'fundlix-2.0-v1', seed, poolCaseIds });
writeFileSync(join(dir, 'selection.json'), selectionJson(selection), { flag: 'wx', mode: 0o600 });
save('ten.json', book);
save('questions.json', questions(book));
save('review-questions.json', review);
