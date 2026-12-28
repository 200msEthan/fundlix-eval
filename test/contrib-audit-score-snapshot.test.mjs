import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditScoreSnapshot } from '../examples/contrib/audit-score-snapshot.mjs';

const root = await mkdtemp(join(tmpdir(), 'audit-score-snapshot-'));
test.after(() => rm(root, { recursive: true, force: true }));

// The public synthetic batch, scored once by the existing offline demo.
const { outputDirectory: original } = JSON.parse(execFileSync(process.execPath,
  [fileURLToPath(new URL('../src/cli-batch.mjs', import.meta.url)), 'demo', join(root, 'batch')], { encoding: 'utf8' }));
const originalSha256 = createHash('sha256').update(await readFile(join(original, 'result.json'))).digest('hex');

let copies = 0;
async function copy() {
  const directory = join(root, 'copy-' + (copies += 1));
  await cp(original, directory, { recursive: true });
  return directory;
}
async function edit(directory, name, change) {
  const file = join(directory, name);
  await writeFile(file, change(await readFile(file, 'utf8')));
}
const setDigest = digest => text => JSON.stringify({ ...JSON.parse(text), resultSha256: digest });

test('the public synthetic batch matches, with and without the pinned digest', async () => {
  const digests = { resultSha256: originalSha256, recordedSha256: originalSha256 };
  assert.deepEqual(await auditScoreSnapshot(original), { status: 'MATCH', ...digests, expectedSha256: null });
  assert.deepEqual(await auditScoreSnapshot(original, { expectedSha256: originalSha256 }),
    { status: 'MATCH', ...digests, expectedSha256: originalSha256 });
});

test('one more byte in result.json is a mismatch, also when the JSON means the same', async () => {
  const directory = await copy();
  await edit(directory, 'result.json', text => text + '\n');
  const audit = await auditScoreSnapshot(directory);
  assert.equal(audit.status, 'DIGEST_MISMATCH');
  assert.equal(audit.recordedSha256, originalSha256);
  assert.notEqual(audit.resultSha256, originalSha256);
  assert.equal((await auditScoreSnapshot(directory, { expectedSha256: originalSha256 })).status, 'DIGEST_MISMATCH');
});

test('replacing both files is only local consistency and disagrees with the pinned digest', async () => {
  const directory = await copy();
  await edit(directory, 'result.json', text => text + '\n');
  const { resultSha256 } = await auditScoreSnapshot(directory);
  await edit(directory, 'provenance.json', setDigest(resultSha256));
  assert.equal((await auditScoreSnapshot(directory)).status, 'MATCH');
  assert.deepEqual(await auditScoreSnapshot(directory, { expectedSha256: originalSha256 }), {
    status: 'EXPECTED_DIGEST_MISMATCH', resultSha256, recordedSha256: resultSha256, expectedSha256: originalSha256,
  });
});

test('a file that cannot be compared gives one fixed code', async () => {
  for (const [name, change, code] of [
    ['result.json', () => '{', 'INVALID_RESULT'],
    ['result.json', () => '{"schema":"other@1"}', 'INVALID_RESULT'],
    ['provenance.json', () => 'null', 'INVALID_PROVENANCE'],
    ['provenance.json', () => '{"schema":"other@1"}', 'INVALID_PROVENANCE'],
    ['provenance.json', setDigest(undefined), 'MISSING_DIGEST'],
    ['provenance.json', setDigest(originalSha256.toUpperCase()), 'MISSING_DIGEST'],
  ]) {
    const directory = await copy();
    await edit(directory, name, change);
    await assert.rejects(auditScoreSnapshot(directory), { message: code });
  }
});

test('a missing file stays missing', async () => {
  for (const name of ['result.json', 'provenance.json']) {
    const directory = await copy();
    await rm(join(directory, name));
    const before = await readdir(directory);
    await assert.rejects(auditScoreSnapshot(directory), { message: 'MISSING_FILE' });
    assert.deepEqual(await readdir(directory), before);
  }
});

test('the directory and a pinned digest must be explicit and valid', async () => {
  await assert.rejects(auditScoreSnapshot(), { message: 'INVALID_DIRECTORY' });
  await assert.rejects(auditScoreSnapshot(''), { message: 'INVALID_DIRECTORY' });
  for (const expectedSha256 of ['', 'abc', originalSha256.toUpperCase()]) {
    await assert.rejects(auditScoreSnapshot(original, { expectedSha256 }), { message: 'INVALID_EXPECTED_DIGEST' });
  }
});
