import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { installation, enable, remove, status, version } from '../src/agents-install.mjs';
import { guard } from '../src/agents-run.mjs';

function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'agent-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  return home;
}
test('default and noninteractive first use never install or expose credentials', t => {
  const home = fixture(t);
  const run = (...args) => spawnSync(process.execPath, ['bin/fundlix-eval.mjs', 'agents', ...args],
    { env: { HOME: home, USERPROFILE: home, FUNDLIX_EVAL_OPENAI_KEY: 'private-token' }, encoding: 'utf8' });
  const r = run('doctor');
  assert.equal(JSON.parse(r.stdout).enabled, false);
  assert.doesNotMatch(r.stdout, /private-token/);
  assert.match(run('compare').stderr, /AGENTS_DISABLED/);
  assert.equal(run('enable', 'oops').status, 2);
  assert.equal(existsSync(installation(home).dir), false);
});
test('pin per target, reject truncated and substituted assets before execution', async t => {
  for (const platform of ['darwin','linux','win32']) for (const arch of ['arm64','x64']) {
    const pin = installation('home', platform, arch);
    assert.match(pin.sha256, /^[a-f0-9]{64}$/);
    assert.ok(pin.url.includes('/v' + version + '/'));
  }
  assert.throws(() => installation('home','other','x64'), /UNSUPPORTED/);
  const pin = { ...installation(fixture(t)), size: 3 };
  for (const body of ['x', 'bad', 'four']) {
    await assert.rejects(enable(pin, async () => new Response(body)), /INTEGRITY/);
    assert.equal(status(pin).installed, false);
  }
});
test('disable retains verified cache, uninstall removes only dedicated files',
  { skip: process.platform === 'win32' }, async t => {
    const home = fixture(t);
    const body = '#!/bin/sh\necho magpie ' + version + '\n';
    const pin = { ...installation(home), size: body.length,
      sha256: createHash('sha256').update(body).digest('hex') };
    await enable(pin, async () => new Response(body));
    assert.equal(status(pin).enabled, true);
    const other = join(pin.dir, 'unrelated');
    writeFileSync(other, 'keep');
    remove(pin, false);
    assert.deepEqual(status(pin), { installed: true, enabled: false, version });
    await enable(pin, () => assert.fail('unexpected download'));
    assert.equal(status(pin).enabled, true);
    rmSync(pin.file);
    writeFileSync(pin.file, 'tampered');
    assert.throws(() => status(pin), /INTEGRITY/);
    remove(pin, true);
    assert.equal(existsSync(other), true);
    assert.equal(status(pin).installed, false);
  });
test('one authorized upstream call per slot and confirmed model required', async t => {
  const relay = guard('temporary', 'fixed', async body => ({
    status: 'completed', model: body.input === 'wrong' ? 'other' : 'fixed'
  }));
  await new Promise(resolve => relay.server.listen(0, '127.0.0.1', resolve));
  t.after(() => relay.server.close());
  const request = (data, token = 'temporary') => fetch(
    'http://127.0.0.1:' + relay.server.address().port + '/v1/responses',
    { method: 'POST', headers: { authorization: 'Bearer ' + token }, body: JSON.stringify(data) });
  assert.equal((await request({model:'fixed'})).status, 403);
  await relay.answer(async () => {
    assert.equal((await request({model:'fixed'}, 'bad')).status, 403);
    assert.equal((await request({model:'other'})).status, 400);
    const pair = await Promise.all([request({model:'fixed'}),request({model:'fixed'})]);
    assert.equal(pair.filter(r => r.ok).length, 1);
    return 'answer';
  });
  assert.equal(relay.calls(), 1);
  await assert.rejects(relay.answer(async () => {
    assert.equal((await request({model:'fixed',input:'wrong'})).status, 502);
    return 'unverified';
  }), /NO_CONFIRMED/);
});

test('offline comparison never requires Magpie, live preflight requires exact budget', async t => {
  const { freezeSelection } = await import('../src/frozen-selection.mjs');
  const { collectCandidate } = await import('../integrations/agent-matrix.mjs');
  const { readFileSync } = await import('node:fs');
  const home = fixture(t);
  const book = JSON.parse(readFileSync('examples/native/v1.4-cli-cases-v2.json'));
  const strata = JSON.parse(readFileSync('examples/native/frozen-strata.json'));
  const selection = freezeSelection(book, strata, 'demo');
  const config = { schema: 'fundlix-eval-matrix-config@1', candidates:
    ['one','two'].map(id => ({ id, agent: id, model: 'openai/fixed' })) };
  const capture = await collectCandidate(book, selection, config, 'one', 'synthetic-fixture', () => 'unknown');
  const [b, s, c, a, scripts] = [book, selection, config, capture,
    { one: 'test/agents.test.mjs', two: 'test/agents.test.mjs' }].map((data, i) => {
    const path = join(home, i + '.json');
    writeFileSync(path, JSON.stringify(data));
    return path;
  });
  const run = (...args) => spawnSync(process.execPath, ['bin/fundlix-eval.mjs','agents','compare',...args],
    { env: { HOME: home, USERPROFILE: home }, encoding: 'utf8' });
  assert.equal(JSON.parse(run(b, s, c, a).stdout).plannedResultSlots, 10);
  assert.match(run('--live', b, s, c, scripts, '11').stderr, /MAX_CALLS_MUST_EQUAL_10/);
  assert.match(run('--live', b, s, c, scripts, '10').stderr, /AGENTS_DISABLED/);
  assert.equal(existsSync(installation(home).dir), false);
});

test('local protocol checks never install on demand or accept an unknown route', async t => {
  const home = fixture(t);
  const pin = installation(home);
  const run = (...args) => spawnSync(process.execPath, ['bin/fundlix-eval.mjs', 'agents', 'check', ...args],
    { env: { HOME: home, USERPROFILE: home, ANTHROPIC_API_KEY: 'private-token' }, encoding: 'utf8' });
  const disabled = run('anthropic');
  assert.equal(disabled.status, 2);
  assert.match(disabled.stderr, /AGENTS_DISABLED/);
  assert.doesNotMatch(disabled.stderr + disabled.stdout, /private-token/);
  assert.equal(run('anthropic', 'extra').status, 2);
  assert.equal(existsSync(pin.dir), false);
  const { checkProtocols } = await import('../src/agents-check.mjs');
  await assert.rejects(checkProtocols(pin, 'unknown'), /UNSUPPORTED_PROVIDER/);
});
