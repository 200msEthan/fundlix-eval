import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { fixture, inspect } from '../custody/example.mjs';

test('independent fictional keys bind one original, without provider claims', () => {
  const { bundle, trust } = fixture();
  assert.equal(trust.captureKey.type, 'public');
  assert.equal(trust.gatewayKey.type, 'public');
  assert.deepEqual(inspect(bundle, trust), {
    namespace: 'synthetic-fixture',
    verifiedAttempts: 1,
    planned: 30,
    providerExecution: 'unverified'
  });
  assert.throws(() => inspect(bundle, { ...trust, index: 1 }), /CAPTURE_MISMATCH/);
  assert.throws(
    () => inspect(bundle, { ...trust, gatewayKey: trust.captureKey }),
    /SHARED_AUTHORITY/
  );
  assert.throws(
    () => inspect(bundle, { ...trust, gatewayKey: fixture().trust.gatewayKey }),
    /RECEIPT_MISMATCH/
  );
});

test('refuse swapped receipts, changed usage, altered bytes and a different population', () => {
  const { bundle, trust } = fixture();
  const receipt = structuredClone(bundle.receipt);
  receipt.statement.costMicrosUsd++;
  for (const changes of [
    { receipt },
    { receipt: fixture().bundle.receipt },
    { capture: { ...bundle.capture, signature: bundle.capture.signature + ' ' } },
    { artifact: Buffer.concat([bundle.artifact, Buffer.from('\n')]) }
  ])
    assert.throws(() => inspect({ ...bundle, ...changes }, trust), /CAPTURE_MISMATCH/);
  assert.throws(() => inspect({ ...bundle, receipt: null }, trust), /MISSING_RECEIPT/);
  const plan = structuredClone(trust.plan);
  plan.candidate.sourceType = 'operator-capture';
  assert.throws(() => inspect(bundle, { ...trust, plan }), /WRONG_NAMESPACE/);
});

test('demo emits repeatable aggregate diagnostics only', () => {
  const run = () =>
    execFileSync(
      process.execPath,
      [fileURLToPath(new URL('../custody/example.mjs', import.meta.url))],
      { encoding: 'utf8', env: {} }
    );
  const output = run();
  assert.equal(output, run());
  assert.doesNotMatch(output, /signature|PRIVATE KEY|USDm|runId|Sha256/);
  assert.equal(Object.keys(JSON.parse(output).negatives).length, 5);
});
