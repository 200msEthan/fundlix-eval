import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cp, mkdtemp, readFile, readdir, rename, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { auditTaskHandoff } from '../examples/contrib/audit-task-handoff.mjs';
import { prepare } from '../src/prepare-cli-smoke.mjs';

const root = await mkdtemp(join(tmpdir(), 'audit-task-handoff-'));
test.after(() => rm(root, { recursive: true, force: true }));

// The public synthetic questions, prepared once by the existing step. No model is called.
const original = join(root, 'prepared');
const { tasks } = await prepare(original, 'handoff-marker', undefined, '2', 'synthetic-fixture');
const [first, second] = tasks;

let copies = 0;
async function copy() {
  const directory = join(root, 'copy-' + (copies += 1));
  await cp(original, directory, { recursive: true });
  return directory;
}
async function edited(name, change) {
  const directory = await copy(), file = join(directory, name), doc = JSON.parse(await readFile(file, 'utf8'));
  change(name === 'tasks.json' ? doc.tasks : doc.cases, doc);
  await writeFile(file, JSON.stringify(doc));
  return directory;
}
const rejects = async (directory, code) => assert.rejects(auditTaskHandoff(directory), { message: code });

async function snapshot(directory) {
  const names = (await readdir(directory, { recursive: true, withFileTypes: true })).filter(entry => entry.isFile())
    .map(entry => join(entry.parentPath ?? entry.path, entry.name)).sort();
  return Promise.all(names.map(async name => [name, await readFile(name, 'hex')]));
}

test('an unmodified prepared batch matches, in any row order, and is only read', async () => {
  const before = await snapshot(original);
  assert.deepEqual(await auditTaskHandoff(original), { status: 'MATCH', cases: tasks.length });
  assert.deepEqual(await snapshot(original), before);
  assert.equal((await auditTaskHandoff(await edited('tasks.json', rows => rows.reverse()))).status, 'MATCH');
});

test('a copied row is a duplicate binding, with another Run ID or as an exact copy, in both files', async () => {
  for (const name of ['tasks.json', 'manifest.json']) {
    await rejects(await edited(name, rows => rows.push({ ...rows[0], runId: 'another-run' })), 'DUPLICATE_BINDING');
    await rejects(await edited(name, rows => rows.push({ ...rows[0] })), 'DUPLICATE_BINDING');
    await rejects(await edited(name, rows => { rows[1].runId = rows[0].runId; }), 'DUPLICATE_BINDING');
  }
});

test('a missing or an extra row fails', async () => {
  await rejects(await edited('tasks.json', rows => rows.pop()), 'MISSING_TASK');
  await rejects(await edited('manifest.json', rows => rows.pop()), 'UNEXPECTED_TASK');
  await rejects(await edited('tasks.json', rows => rows.splice(0)), 'INVALID_TASKS');
});

test('swapped Run IDs and a digest that only one file has fail', async () => {
  await rejects(await edited('tasks.json', rows => {
    [rows[0].runId, rows[1].runId] = [rows[1].runId, rows[0].runId];
  }), 'RUN_ID_MISMATCH');
  await rejects(await edited('tasks.json', rows => { rows[0].promptSha256 = 'a'.repeat(64); }), 'RECORDED_DIGEST_MISMATCH');
});

test('one added newline in a question fails, also when the text looks the same', async () => {
  const directory = await copy(), file = join(directory, first.questionFile);
  await writeFile(file, await readFile(file, 'utf8') + '\n');
  await rejects(directory, 'QUESTION_BYTES_CHANGED');
  await rm(file);
  await rejects(directory, 'MISSING_QUESTION');
});

test('a path that the Case ID does not imply is refused, also when its bytes are right', async () => {
  const directory = await edited('tasks.json', rows => { rows[0].questionFile = 'questions/renamed.txt'; });
  await rename(join(directory, first.questionFile), join(directory, 'questions/renamed.txt'));
  await rejects(directory, 'UNEXPECTED_PATH');
  await rejects(await edited('tasks.json', rows => { rows[0].questionFile = second.questionFile; }), 'UNEXPECTED_PATH');
  await rejects(await edited('tasks.json', rows => { rows[0].reportFile = '../report.json'; }), 'UNEXPECTED_PATH');
  await rejects(await edited('tasks.json', rows => { rows[0].caseId = '../manifest'; }), 'INVALID_TASKS');
});

test('a question behind a symlink is refused', { skip: process.platform === 'win32' }, async () => {
  const directory = await copy(), file = join(directory, first.questionFile);
  await rename(file, join(directory, 'elsewhere.txt'));
  await symlink(join(directory, 'elsewhere.txt'), file);
  await rejects(directory, 'UNREADABLE_FILE');
});

test('a batch that is not synthetic, or not a prepared batch, is refused', async () => {
  await rejects(await edited('manifest.json', (_, doc) => { doc.sourceType = 'operator-capture'; }), 'NOT_SYNTHETIC');
  await rejects(await edited('manifest.json', (_, doc) => { doc.schema = 'other@1'; }), 'INVALID_MANIFEST');
  const directory = await copy();
  await writeFile(join(directory, 'tasks.json'), '{"tasks":[],"tasks":[]}');
  await rejects(directory, 'INVALID_TASKS');
  await rm(join(directory, 'tasks.json'));
  await rejects(directory, 'MISSING_FILE');
  await rejects('', 'INVALID_DIRECTORY');
});

test('the command prints no question text and no Run ID', async () => {
  const script = fileURLToPath(new URL('../examples/contrib/audit-task-handoff.mjs', import.meta.url));
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: 'utf8' });
  const good = run(original);
  assert.deepEqual([good.status, good.stdout, good.stderr], [0, `{"status":"MATCH","cases":${tasks.length}}\n`, '']);
  const bad = run(await edited('tasks.json', rows => rows.push({ ...rows[0], runId: 'another-run' })));
  assert.deepEqual([bad.status, bad.stdout, bad.stderr], [1, '', 'DUPLICATE_BINDING\n']);
  assert.equal(run().status, 1);
});
