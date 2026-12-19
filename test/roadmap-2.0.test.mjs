import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { evaluate, questions } from '../src/evaluate.mjs';
import { verifySelection } from '../src/frozen-selection.mjs';

const read = file => JSON.parse(readFileSync(file, 'utf8'));
const fixtures = new URL('../examples/roadmap/', import.meta.url);
const book = read(new URL('fundlix-2.0-v1.json', fixtures));
const review = read(new URL('review-2.0-v1.json', fixtures));
const wrong = read(new URL('fixtures/roadmap-2.0-wrong.json', import.meta.url));
const answer = c => c.rubric.criteria[0].acceptedLines[0];
function score(reply) {
  const answers = book.cases.map(c => ({
    caseId: c.id, caseVersion: c.version, rubricVersion: c.rubric.version,
    status: 'completed', answer: reply(c)
  }));
  return evaluate(book, { schema: 'fundlix-eval-answers@1', answers });
}

test('64 distinct prompts, eight per topic, with separate reviewer material', () => {
  const prompts = questions(book);
  assert.equal(new Set(prompts.map(q => q.prompt)).size, 64);
  assert.deepEqual(new Set(Object.keys(wrong)), new Set(book.cases.map(c => c.id)));
  for (const topic of ['cash', 'pension', 'fire', 'life', 'nav', 'source', 'run', 'trust']) {
    assert.equal(book.cases.filter(c => c.id.startsWith(topic + '-')).length, 8);
  }
  for (const c of book.cases) {
    assert.ok(!c.prompt.normalize('NFKC').includes(answer(c).normalize('NFKC')), c.id);
    assert.match(c.rubric.criteria[0].label, /^Fundlix #\d+ · .+/);
    assert.equal(c.rubric.version, '2');
  }
  assert.equal(review.length, 8);
  assert.equal(new Set([...book.cases, ...review].map(c => c.id)).size, 72);
  for (const c of review) {
    assert.equal(new Set(c.checks).size, 4);
    assert.ok(c.prompt && c.veto && c.issue);
  }
});

test('one plausible mistake per task, explicit vetoes, format and missingness', () => {
  assert.equal(score(answer).summary.pass, 64);
  assert.equal(score(c => answer(c) + '。').summary.pass, 64);
  const negatives = score(c => wrong[c.id]);
  assert.deepEqual(negatives.summary, { total: 64, pass: 0, fail: 57, blocked: 7, unscored: 0 });
  for (const [i, row] of negatives.results.entries()) {
    assert.equal(row.verdict, book.cases[i].rubric.redLines.length ? 'blocked' : 'fail', row.caseId);
  }
  assert.equal(score(c => answer(c) + '\n' + wrong[c.id]).summary.pass, 0);
  const missing = evaluate(book, { schema: 'fundlix-eval-answers@1', answers: [] });
  assert.equal(missing.summary.unscored, 64);
  assert.ok(missing.results.every(r => r.points === null));
});

test('independent cash, pension and career schedules reproduce the boundaries', () => {
  const check = (id, expected) => assert.equal(answer(book.cases.find(c => c.id === id)), expected, id);
  const balances = (month, bill, extra) => {
    let cash = 60000;
    return Array.from({ length: 12 }, (_, i) => cash += 4000 - extra - (i + 1 === month ? bill : 0));
  };
  const low = rows => Math.min(...rows);
  const cap = Math.floor(Math.min(...balances(4, 20000, 0).map((n, i) => (n - 50000) / (i + 1))));
  const rows = balances(4, 20000, cap);
  check('cash-floor', '月划=' + cap + '元，最紧=第' + (rows.indexOf(low(rows)) + 1) + '月');
  assert.equal(low(rows), 50000);
  assert.ok(low(balances(4, 20000, cap + 1)) < 50000);
  const early = balances(2, 20000, 0);
  check('cash-early', '首次=第' + (early.findIndex(n => n < 50000) + 1) + '月，缺口=' + (50000 - low(early)) + '元');
  check('cash-shock', '缺口=' + (50000 - low(balances(4, 30000, 0))) + '元，月追加=0元');
  let target = 0, regular = 180000, pause = regular;
  for (let m = 1; m <= 120; m++) {
    target += m <= 60 ? 8000 : 5000;
    regular += 3000;
    if (m > 12) pause += 3000;
  }
  check('pension-pause', '原缺口=' + (target - regular) + '元，新缺口=' + (target - pause) + '元，增加=' + (regular - pause) + '元');
  const cents = (target - 180000) * 100;
  check('pension-restart', '月存=' + (Math.ceil(cents / 108) / 100).toFixed(2) + '元');
  check('pension-cent', '差额=' + ((cents - 499999 * 120) / 100).toFixed(2) + '元');
  const career = Array.from({ length: 12 }, (_, i) => -12000 - 14000 * Math.min(i + 1, 2) + 4000 * Math.max(i - 1, 0));
  check('life-career', '少=' + -career[1] + '元，追平=第' + (career.findIndex(n => n >= 0) + 1) + '月');
});

test('search full and partial retirement by month including the preceding failure', () => {
  function simulate(age, part) {
    let balance = 600000;
    for (let m = 0; m < (age - 40) * 12; m++) balance += 10000;
    const start = balance;
    let first;
    for (let m = 0; m < (80 - age) * 12; m++) {
      balance -= part && m < (60 - age) * 12 ? 2500 : 5000;
      if (balance < 0) first ??= m + 1;
    }
    return { start, first, balance };
  }
  for (const part of [false, true]) {
    const age = Array.from({ length: 21 }, (_, i) => 40 + i).find(a => !simulate(a, part).first);
    const prior = simulate(age - 1, part);
    const expected = part ? '提前一年缺口=' + -prior.balance : '本金=' + simulate(age, part).start;
    assert.equal(answer(book.cases.find(c => c.id === (part ? 'fire-part' : 'fire-stop'))),
      '年龄=' + age + '岁，' + expected + '元');
    if (!part) assert.equal(answer(book.cases.find(c => c.id === 'fire-prior')),
      '首次不足=第' + prior.first + '月，缺口=' + -prior.balance + '元');
  }
});

test('replay native 3+3+4, detect drift and keep answers out of both handoffs', t => {
  const dir = mkdtempSync(join(tmpdir(), 'roadmap-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const focus = ['cash-floor', 'pension-pause', 'nav-match', 'run-resume'];
  const run = (out, seed, ids = focus) => execFileSync(process.execPath,
    [fileURLToPath(new URL('prepare.mjs', fixtures)), join(dir, out), seed, ...ids], { stdio: 'pipe' });
  const get = (file, out = 'one') => read(join(dir, out, file + '.json'));
  run('one', 'rc1');
  run('two', 'rc1', [...focus].reverse());
  const selection = get('selection'), bank = get('bank'), ten = get('ten');
  assert.deepEqual(selection, get('selection', 'two'));
  assert.equal(get('pool').poolCaseIds.length, 60);
  assert.deepEqual(get('changes'), book.cases);
  assert.deepEqual(ten.cases.map(c => c.id), [
    'lantern-envelope', 'asof-stale', 'missing-holdings', 'cash-currency', 'life-switch',
    'source-coverage', ...focus.sort()
  ]);
  assert.deepEqual(verifySelection(selection, bank), ten.cases.slice().sort((a,b) => a.id < b.id ? -1 : 1));
  assert.deepEqual(get('questions'), questions(ten));
  assert.deepEqual(get('review-questions'), review.map(({ id, prompt }) => ({ id, prompt })));
  bank.cases.at(-1).prompt += '!';
  assert.throws(() => verifySelection(selection, bank), /MISMATCH/);
  assert.throws(() => run('one', 'rc2'), /EEXIST/);
  assert.throws(() => run('bad', 'rc1', [...focus.slice(1), focus[1]]), /distinct/);
  assert.throws(() => run('bad', 'rc1', [...focus.slice(1), 'missing-holdings']), /distinct/);
});
