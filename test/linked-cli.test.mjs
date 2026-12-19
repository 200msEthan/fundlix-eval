import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawnSync } from 'node:child_process';

const root = fileURLToPath(new URL('../', import.meta.url));
function linked(t) {
  const dir = mkdtempSync(join(tmpdir(), 'eval-link-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const link = join(dir, '中文 # checkout');
  symlinkSync(root, link, 'junction');
  return link;
}
const node = (...args) => spawnSync(process.execPath, args, {
  encoding: 'utf8', env: { PATH: process.env.PATH }
});

test('linked checkout emits identical offline output and rejects invalid arguments', t => {
  const link = linked(t);
  for (const [file, arg] of [
    ['memory/compare.mjs', 'example'],
    ['pilot/cli.mjs', 'freeze'],
    ['analysis/paired.mjs', 'models'],
    ['calibration/example.mjs', 'plan']
  ]) {
    const direct = node(join(root, file), arg);
    const viaLink = node(join(link, file), arg);
    assert.equal(direct.status, 0, direct.stderr);
    assert.ok(direct.stdout.length > 0);
    assert.equal(viaLink.status, 0, viaLink.stderr);
    assert.equal(viaLink.stdout, direct.stdout, file);
  }
  for (const file of ['analysis/routes.mjs', 'memory/overlap.mjs', 'analysis/order.mjs']) {
    const result = node(join(link, file));
    assert.equal(result.status, 2, file);
    assert.match(result.stderr, /USAGE/);
    assert.equal(result.stdout, '');
  }
});

test('importing a CLI under a linked path never starts it, even with a matching argument', t => {
  const script = join(linked(t), 'memory/compare.mjs');
  const code = 'await import(' + JSON.stringify(pathToFileURL(script).href) + ')';
  const result = node('--input-type=module', '-e', code, script, 'example');
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('older Node fallback resolves the entry only and ignores an unrelated import', t => {
  const link = linked(t);
  const helper = pathToFileURL(join(root, 'src/is-main.mjs')).href;
  const dir = mkdtempSync(join(tmpdir(), 'eval-entry-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const source = join(dir, 'source');
  mkdirSync(source);
  const entry = join(source, 'entry.mjs');
  writeFileSync(entry, `
    import { isMain } from ${JSON.stringify(helper)};
    import assert from 'node:assert/strict';
    assert.equal(isMain({filename: import.meta.filename}), true);
    assert.equal(isMain({filename: ${JSON.stringify(join(link, 'pilot/cli.mjs'))}}), false);
    assert.equal(isMain({main: false, filename: import.meta.filename}), false);
  `);
  const alias = join(dir, 'linked');
  symlinkSync(source, alias, 'junction');
  const result = node(join(alias, 'entry.mjs'));
  assert.equal(result.status, 0, result.stderr);
});
