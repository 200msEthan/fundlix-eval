// Exercise the public Fundlix consumer with its local fixture transport.
// This measures encoded revision identities, not model answers.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { check, hash } from '../pilot/freeze.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';
import { suiteSha256 } from './compare.mjs';

const revision = 'f6f07c0ade981c93786b214d6100e4269978ffd7';
const { facts, questions } = JSON.parse(readFileSync(new URL('./fiction.json', import.meta.url)));
const query = (field) => 'fiction-' + field + ':';
const key = ({ libraryId, id, revision, sha256 }) =>
  JSON.stringify([libraryId, id, revision, sha256]);

// Derive owner mutations from the timeline independently of expected retrieval.
export function timeline() {
  const edits = [];
  for (const [id, owner, field, from, to, value] of facts) {
    const previous = facts.find((f) => f[1] === owner && f[2] === field && f[4] === from);
    edits.push({
      id,
      owner,
      field,
      day: from,
      operation: previous ? 'revise' : 'save',
      text: query(field) + ' ' + value
    });
    if (to && !facts.some((f) => f[1] === owner && f[2] === field && f[3] === to))
      edits.push({ id, owner, field, day: to, operation: 'forget' });
  }
  return edits.sort((a, b) => a.day.localeCompare(b.day));
}

async function mutate(library, edit, current, revisions) {
  const { id, operation, text, owner, field } = edit;
  const slot = owner + '/' + field;
  const prior = current.get(slot);
  const intent = {
    explicit: true,
    libraryId: library.libraryId,
    operation,
    intentId: 'fiction-' + id + '-' + operation,
    origin: 'synthetic-test',
    ...(text ? { approvedTextHash: hash(text) } : {}),
    ...(prior ? { entryId: prior.id, expectedRevision: prior.revision } : {})
  };
  if (operation === 'forget') {
    await library.forget(prior.id, prior.revision, { intent });
    current.delete(slot);
    return;
  }
  const receipt = prior
    ? await library.revise(prior.id, prior.revision, { text }, { intent })
    : await library.save({ text }, { intent });
  check(receipt.sha256 === hash(text) && receipt.libraryId === library.libraryId, 'WRITE_MISMATCH');
  current.set(slot, receipt);
  revisions.set(key(receipt), id);
}

export function observe(result, libraryId, revisions) {
  const { memory } = result;
  check(
    result.mode === 'fixture' &&
      result.modelCalls === 0 &&
      result.status === 'completed' &&
      memory.libraryId === libraryId &&
      memory.mode === (libraryId ? 'read-only' : 'temporary') &&
      memory.requests.length > 0,
    'RUNTIME_INCOMPLETE'
  );
  const seen = new Set();
  for (const request of memory.requests) {
    check(Array.isArray(request.consumed), 'MISSING_OBSERVATION');
    for (const ref of request.consumed) {
      const id = revisions.get(key(ref));
      check(id, 'UNKNOWN_REVISION');
      seen.add(id);
    }
  }
  return [...seen].sort();
}

async function exercise(repo, root) {
  const load = (name) => import(pathToFileURL(join(repo, 'src', name)).href);
  const { openMemoryLibrary } = await load('memory/library.mts');
  const { runMemoryRecall } = await load('memory-recall-demo.mjs');
  const libraries = new Map(),
    revisions = new Map(),
    current = new Map();
  const edits = timeline(),
    rows = [];
  try {
    for (const owner of new Set(facts.map((f) => f[1])))
      libraries.set(
        owner,
        await openMemoryLibrary({ directory: join(root, owner), writable: true })
      );
    const ordered = questions.slice().sort((a, b) => a[3].localeCompare(b[3]));
    for (const [i, [id, owner, field, day]] of ordered.entries()) {
      while (edits.length && edits[0].day <= day) {
        const edit = edits.shift();
        await mutate(libraries.get(edit.owner), edit, current, revisions);
      }
      const expected = facts
        .filter((f) => f[1] === owner && f[2] === field && f[3] <= day && (!f[4] || day < f[4]))
        .map((f) => f[0]);
      const row = { id, expected, ownerSelected: owner !== null };
      for (const mode of i % 2 ? ['on', 'off'] : ['off', 'on']) {
        const temporary = mode === 'off' || owner === null;
        const result = await runMemoryRecall({
          temporary,
          libraryDirectory: temporary ? undefined : join(root, owner),
          query: query(field),
          outputRoot: join(root, 'runs', id, mode)
        });
        row[mode] = observe(result, temporary ? null : libraries.get(owner).libraryId, revisions);
      }
      rows.push(row);
    }
  } finally {
    for (const library of libraries.values()) await library.close();
  }
  return {
    schema: 'fundlix-memory-runtime-fixture@1',
    revision,
    suiteSha256,
    modelCalls: 0,
    semanticQuality: 'unmeasured',
    rows
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  check(process.argv.length === 3, 'USAGE');
  const repo = realpathSync(process.argv[2]);
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: repo,
      encoding: 'utf8',
      env: { PATH: process.env.PATH }
    }).trim();
  check(git('rev-parse', 'HEAD') === revision && !git('status', '--porcelain'), 'CHECKOUT_CHANGED');
  const root = mkdtempSync(join(realpathSync(tmpdir()), 'fundlix-fiction-'));
  try {
    process.stdout.write(selectionJson(await exercise(repo, root)));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}
