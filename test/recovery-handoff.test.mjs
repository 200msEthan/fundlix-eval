import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  realpathSync,
  readdirSync,
  rmSync,
  statSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { prepare } from '../src/prepare-cli-smoke.mjs';
import { hash } from '../pilot/freeze.mjs';
import { grade, fingerprint } from '../integrations/candidate.mjs';
import { handoff } from '../analysis/roadmap/handoff.mjs';
const load = (name) => readFileSync(new URL('../examples/native/' + name, import.meta.url));
function snapshot(dir) {
  const files = readdirSync(dir, { recursive: true })
    .sort()
    .filter((f) => statSync(join(dir, f)).isFile());
  return hash(JSON.stringify(files.map((f) => [f, hash(readFileSync(join(dir, f)))])));
}
async function fixture(t) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'handoff-')));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data));
  const { tasks } = await prepare(join(dir, 'batch'), 'fixture');
  const book = load('v1.4-cli-cases-v2.json');
  const { cases } = JSON.parse(book);
  writeFileSync(join(dir, 'batch/release-casebook.json'), book);
  mkdirSync(join(dir, 'project'));
  write('project/project.json', {});
  const candidateSha = 'f'.repeat(40);
  write('plan.json', {
    candidateSha,
    cases: tasks.map((r, i) => ({
      ...r,
      caseVersion: cases[i].version,
      rubricVersion: cases[i].rubric.version
    }))
  });
  const frozen = fingerprint(dir);
  write('freeze.json', { candidateSha, frozen });
  const ticket = (i) => ({ candidateSha, frozen, caseId: tasks[i].caseId, runId: tasks[i].runId });
  const records = [];
  for (const [i, { caseId, runId, reportFile }] of tasks.entries()) {
    if (i >= 4) {
      records.push({ ...ticket(i), kind: 'unsubmitted' });
      continue;
    }
    write(caseId + '.attempt', runId);
    if (i === 3) continue;
    const r = JSON.parse(load('lantern.report.json'));
    const text = i === 2 ? 'wrong' : cases[i].rubric.criteria[0].acceptedLines[0];
    r.runId = runId;
    Object.assign(r.publication.receipt, { runId, rootId: runId });
    r.publication.content.text = text;
    Object.assign(r.answer, { text, sha256: hash(text), bytes: Buffer.byteLength(text) });
    write('batch/' + reportFile, r);
    write(caseId + '.readback', hash(JSON.stringify(r)));
    if (i < 2) records.push({ ...ticket(i), kind: 'bill', fen: 3 });
  }
  await grade(dir, 0, frozen);
  return { dir, records, ticket, write };
}
test('read twice without creating scores or attempts; reconcile original Run bills', async (t) => {
  const { dir, records, ticket } = await fixture(t);
  const before = snapshot(dir);
  const { rows, ...summary } = await handoff(dir, records);
  assert.deepEqual(summary, {
    planned: 10,
    passed: 2,
    failed: 1,
    unscored: 7,
    pending: 1,
    unsubmitted: 6,
    unknown: 0,
    cost: { knownFen: 6, missing: 2, totalFen: null }
  });
  assert.deepEqual(await handoff(dir, records), { ...summary, rows });
  assert.equal(snapshot(dir), before);
  records.push(records[0], { ...ticket(2), kind: 'bill', fen: 0 });
  assert.deepEqual((await handoff(dir, records)).cost, { knownFen: 6, missing: 1, totalFen: null });
  records.push({ ...ticket(3), kind: 'bill', fen: 1 });
  assert.equal((await handoff(dir, records)).cost.totalFen, 7);
  assert.equal((await handoff(dir, [])).unknown, 6);
});
test('reject mismatched candidate, plan, Run, score and conflicting receipts', async (t) => {
  const { dir, records, write, ticket } = await fixture(t);
  for (const change of [
    { candidateSha: 'other' },
    { frozen: 'other' },
    { runId: 'other' },
    { fen: 4 }
  ])
    await assert.rejects(handoff(dir, [...records, { ...records[0], ...change }]));
  await assert.rejects(handoff(dir, [{ ...ticket(3), kind: 'unsubmitted' }]), /CONFLICT/);
  write(ticket(0).caseId + '.score.json', {});
  await assert.rejects(handoff(dir, records), /SCORE/);
  write(ticket(0).caseId + '.attempt', 'other');
  await assert.rejects(handoff(dir, records), /RUN/);
});
