import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync as exec } from 'node:child_process';
import {
  mkdtempSync,
  realpathSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
  mkdirSync,
  rmSync,
  existsSync
} from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { schedule } from '../integrations/study.mjs';
const entry = fileURLToPath(new URL('../integrations/study.mjs', import.meta.url));
function fixture(t, roles = ['terra']) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'model-study-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const repo = join(dir, 'checkout'),
    state = join(dir, 'state');
  mkdirSync(repo);
  mkdirSync(join(repo, 'src'));
  copyFileSync(
    new URL('./fixtures/study-cli.fixture', import.meta.url),
    join(repo, 'src/research-cli.mjs')
  );
  copyFileSync(
    new URL('../examples/native/lantern.report.json', import.meta.url),
    join(repo, 'original.json')
  );
  const git = (...args) => exec('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();
  git('init', '-q');
  git('add', 'src/research-cli.mjs', 'original.json');
  git(
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=test@example.invalid',
    '-c',
    'commit.gpgsign=false',
    'commit',
    '-qm',
    'fixture'
  );
  const sha = git('rev-parse', 'HEAD');
  const run = (args, live = false) =>
    JSON.parse(
      exec(process.execPath, [entry, ...args], {
        cwd: dir,
        stdio: 'pipe',
        encoding: 'utf8',
        env: {
          HOME: dir,
          PATH: process.env.PATH,
          ...(live ? { ETF_OPENAI_API_KEY: 'test-only-credential' } : {})
        }
      })
    );
  const freeze = () => run(['freeze', state, repo, sha, ...roles]);
  const pin = freeze().studySha256;
  const call = (op, ...extra) => run([op, state, pin, ...extra]);
  const live = (op) => run([op, state, pin, repo, '--live'], true);
  const set = (name, role = 'terra') => writeFileSync(join(state, role, 'behavior'), name);
  const count = (role = 'terra') => {
    const f = join(state, role, 'calls');
    return existsSync(f) ? readFileSync(f, 'utf8').trim().split('\n').length : 0;
  };
  return { repo, state, call, live, set, count, freeze, pin, run };
}
const reject = (f, msg) =>
  assert.throws(
    f,
    (e) => e.status === 2 && e.stderr.includes(msg) && !e.stderr.includes('test-only-credential')
  );
test('counterbalance two or three explicitly selected routes', () => {
  for (const roles of [['terra'], ['terra', 'luna'], ['terra', 'luna', 'astra']]) {
    const order = schedule(roles);
    assert.equal(order.length, 30);
    for (const [i, r] of roles.entries())
      assert.equal(order.filter((o) => o[i] === r).length, 30 / roles.length);
    if (roles.length === 3) assert.equal(new Set(order.map((x) => x.join())).size, 6);
  }
  for (const input of [[], ['terra', 'terra'], ['unknown'], ['constructor']])
    assert.throws(() => schedule(input));
});
test('one same-Run capture per role, single final period tolerance and no retry after failure', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  assert.equal(x.call('status').terra.planned, 30);
  x.set('fail', 'luna');
  reject(() => x.call('first', x.repo), 'USAGE');
  reject(() => x.call('first', x.repo, '--live'), 'CLI_API_KEY_ENV_REQUIRED');
  assert.equal(x.count(), 0);
  const one = x.live('first');
  assert.equal(one.terra.passed, 1);
  assert.equal(one.luna.retrieved, 1);
  assert.equal(one.luna.passed, 0);
  assert.deepEqual(x.live('first'), one);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
  const pair = x.call('pair', 'terra', 'luna');
  assert.equal(pair.byGroup.lookup.leftWins, 1);
  assert.equal(pair.left.summary.missing, 29);
  assert.equal(pair.right.summary.accuracy, 0);
  assert.doesNotMatch(JSON.stringify(pair), /test-only-credential|107 USDm|not-for-parent/);
  const next = x.live('next');
  assert.equal(next.luna.submitted, 2);
  assert.equal(next.terra.submitted, 1);
});
test('recover an interrupted original without a key or another work call', (t) => {
  const x = fixture(t);
  x.set('missing');
  const one = x.live('first');
  assert.equal(one.terra.pending, 1);
  assert.equal(one.terra.retrieved, 0);
  assert.equal(x.call('report', 'terra').summary.planned, 30);
  x.set('pass');
  const fixed = x.call('recover', x.repo);
  assert.equal(fixed.terra.passed, 1);
  assert.deepEqual(x.call('recover', x.repo), fixed);
  assert.equal(x.count(), 1);
  assert.equal(x.call('report', 'terra').rows[0].latencyMs, null);
});
test('a lost work response still permits a verified original, without inventing usage', (t) => {
  const x = fixture(t);
  x.set('lost');
  const r = x.live('first').terra;
  assert.equal(r.retrieved, 1);
  assert.equal(r.observedRequests, 0);
  assert.equal(x.count(), 1);
  assert.equal(x.call('report', 'terra').observed.modelRevisionSha256, null);
});
test('reject stale inputs before the next call and detect score replacement', (t) => {
  const x = fixture(t);
  reject(x.freeze, 'STUDY_COMMAND_FAILED');
  reject(() => x.run(['status', x.state, '0'.repeat(64)]), 'WRONG_STUDY');
  x.live('first');
  for (const [name, message] of [
    ['sales.txt', 'QUESTION_CHANGED'],
    ['terra.plan.json', 'PROJECT_CHANGED'],
    ['terra/project.json', 'PROJECT_CHANGED'],
    ['terra-sales.score', 'SNAPSHOT_CHANGED']
  ]) {
    const f = join(x.state, name),
      bytes = readFileSync(f);
    writeFileSync(
      f,
      name === 'sales.txt'
        ? 'changed'
        : name.endsWith('score')
          ? JSON.stringify({ ...JSON.parse(bytes), submitted: false })
          : '{}'
    );
    reject(() => x.live('next'), message);
    writeFileSync(f, bytes);
  }
  writeFileSync(join(x.repo, 'extra'), 'unreviewed');
  reject(() => x.live('next'), 'CHECKOUT_CHANGED');
  assert.equal(x.count(), 1);
});
test('wrong run, altered answer, and route substitution never yield a pass', (t) => {
  for (const [name, reason] of [
    ['wrong-run', 'WRONG_REPORT'],
    ['invalid', 'REPORT_ANSWER_INTEGRITY'],
    ['mismatch', 'WIRE_MISMATCH']
  ]) {
    const x = fixture(t);
    x.set(name);
    reject(() => x.live('first'), reason);
    assert.equal(x.count(), 1);
    assert.equal(x.call('status').terra.passed, 0);
    x.set('pass');
    assert.equal(x.call('recover', x.repo).terra.retrieved, 0);
  }
});
test('failed terminal answer stays in denominator and is never replaced', (t) => {
  const x = fixture(t);
  x.set('failed');
  const first = x.live('first').terra;
  assert.equal(first.submitted, 1);
  assert.equal(first.retrieved, 0);
  const report = x.call('report', 'terra');
  assert.equal(report.summary.failed, 1);
  assert.equal(report.summary.missing, 29);
  assert.equal(report.summary.accuracy, 0);
  x.set('pass');
  assert.equal(x.live('first').terra.retrieved, 0);
  assert.equal(x.count(), 1);
});

test('adapter-pending failures never seal a terminal snapshot or replay work', (t) => {
  const x = fixture(t);
  x.set('unknown');
  assert.equal(x.live('first').terra.pending, 1);
  assert.equal(x.call('recover', x.repo).terra.pending, 1);
  assert.equal(x.call('report', 'terra').summary.failed, 0);
  assert.equal(x.call('report', 'terra').summary.missing, 30);
  assert.equal(existsSync(join(x.state, 'terra-sales.score')), false);
  assert.equal(existsSync(join(x.state, 'terra-sales.report.json')), false);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
});

test('recovery checks an unscored local original against a fresh same-Run report', (t) => {
  const x = fixture(t);
  x.live('first');
  // Crash after publishing the original but before the score became durable.
  const score = join(x.state, 'terra-sales.score');
  rmSync(score);
  x.set('fail');
  reject(() => x.call('recover', x.repo), 'READBACK_CHANGED');
  assert.equal(existsSync(score), false);
  assert.equal(x.call('status').terra.pending, 1);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
});

test('an unavailable report leaves its row pending while later runs recover', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  x.set('missing');
  x.set('missing', 'luna');
  x.live('first');
  x.live('next');
  x.set('unavailable');
  x.set('pass', 'luna');
  reject(() => x.call('recover', x.repo), 'READBACK_UNAVAILABLE');
  const partial = x.call('status');
  assert.equal(partial.terra.pending, 1);
  assert.equal(partial.luna.passed, 1);
  x.set('pass');
  assert.equal(x.call('recover', x.repo).terra.passed, 1);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
});

test('reservation-only interruption preserves other scores and never resubmits the slot', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  x.live('first');
  const file = (name) => join(x.state, 'luna-sales.' + name);
  for (const name of ['manifest', 'submitted', 'work', 'usage', 'report.json', 'score'])
    rmSync(file(name));
  const status = x.call('status');
  assert.equal(status.terra.passed, 1);
  assert.equal(status.luna.pending, 1);
  assert.equal(status.luna.submitted, 0);
  assert.deepEqual(x.call('recover', x.repo), status);
  assert.deepEqual(x.live('first'), status);
  assert.equal(x.count('luna'), 1);
  assert.equal(x.call('report', 'luna').summary.missing, 30);
  writeFileSync(file('work'), readFileSync(file('reserved')));
  reject(() => x.call('status'), 'RESERVATION_CHANGED');
});

test('a missing manifest cannot hide a later work or score marker', (t) => {
  const x = fixture(t);
  x.live('first');
  rmSync(join(x.state, 'terra-sales.manifest'));
  reject(() => x.call('recover', x.repo), 'RESERVATION_CHANGED');
  assert.equal(x.count(), 1);
});

test('local viewer isolates requested arms and keeps missing rows without embedding originals', (t) => {
  const x = fixture(t, ['terra', 'luna']);
  const view = fileURLToPath(new URL('../analysis/local-view.mjs', import.meta.url));
  function html(pin = x.pin) {
    return exec(process.execPath, [view, x.state, pin, 'luna', 'terra'], {
      stdio: 'pipe',
      encoding: 'utf8',
      env: { HOME: x.state, PATH: process.env.PATH }
    });
  }
  const extract = (page) => {
    assert.doesNotMatch(
      page,
      /107 USDm|test-only-credential|runId|reportSha256|answerSha256|\.report\.json/
    );
    assert.ok(!page.includes(x.state));
    const { studies } = JSON.parse(page.match(/id="data">([\s\S]*?)<\/script>/)[1]);
    assert.deepEqual(Object.keys(studies), ['local']);
    assert.deepEqual(Object.keys(studies.local.series), ['luna', 'terra']);
    return studies.local.series;
  };
  const empty = extract(html());
  assert.ok(empty.luna.every((r) => r.verdict === 'unscored'));
  assert.equal(empty.terra.length, 30);
  x.set('fail', 'luna');
  x.live('first');
  const partial = extract(html());
  assert.equal(partial.luna[0].verdict, 'fail');
  assert.equal(partial.terra[0].verdict, 'pass');
  assert.equal(partial.terra.filter((r) => r.status === 'missing').length, 29);
  assert.equal(x.count(), 1);
  assert.equal(x.count('luna'), 1);
  reject(() => html('0'.repeat(64)), 'WRONG_STUDY');
});
