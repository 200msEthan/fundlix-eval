// A self-contained demonstration. No key files, provider access or production trust roots.
import { generateKeyPairSync, sign, verify } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { demo } from '../pilot/cli.mjs';
import { check, digest, hash } from '../pilot/freeze.mjs';
import { validate } from '../pilot/evidence.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

const namespace = 'synthetic-fixture';
const encode = (value) => Buffer.from(selectionJson(value), 'utf8');
const signed = (statement, key) => ({
  statement,
  signature: sign(null, encode(statement), key).toString('base64')
});

function confirm(record, expected, authority, code) {
  check(
    record && typeof record.signature === 'string' && digest(record.statement) === digest(expected),
    code
  );
  const bytes = Buffer.from(record.signature, 'base64');
  check(
    bytes.toString('base64') === record.signature &&
      verify(null, encode(expected), authority, bytes),
    code
  );
}

// A coordinator supplies the expected plan and public keys independently.
// A gateway receipt binds one preselected attempt. The capture also pins its
// exact bytes. Receipt coverage does not extend to any other trial.
export function inspect(bundle, trust) {
  const { artifact, receipt, capture } = bundle;
  const { plan, captureKey, gatewayKey, index } = trust;
  check(
    plan.candidate.sourceType === namespace && capture.statement.namespace === namespace,
    'WRONG_NAMESPACE'
  );
  check(!captureKey.equals(gatewayKey), 'SHARED_AUTHORITY');
  check(receipt, 'MISSING_RECEIPT');
  const ticket = plan.tickets[index];
  const binding = {
    namespace,
    planSha256: digest(plan),
    ticketSha256: digest(ticket),
    runId: ticket.runId
  };
  confirm(
    capture,
    {
      schema: 'fundlix-fictional-capture@1',
      ...binding,
      artifactSha256: hash(artifact),
      receiptSha256: digest(receipt)
    },
    captureKey,
    'CAPTURE_MISMATCH'
  );
  const evidence = JSON.parse(artifact);
  check(encode(evidence).equals(artifact), 'NONCANONICAL_ARTIFACT');
  const rows = validate(plan, evidence);
  const attempt = rows[index];
  check(attempt?.status === 'completed' && evidence.attempts.length === 1, 'SINGLE_ATTEMPT');
  confirm(
    receipt,
    {
      schema: 'fundlix-fictional-receipt@1',
      ...binding,
      answerSha256: attempt.answerSha256,
      costEvidence: attempt.costEvidence,
      costMicrosUsd: attempt.costMicrosUsd
    },
    gatewayKey,
    'RECEIPT_MISMATCH'
  );
  return { namespace, verifiedAttempts: 1, planned: rows.length, providerExecution: 'unverified' };
}

export function fixture() {
  const [plan, evidence] = demo('single');
  const index = 0;
  const attempt = evidence.attempts[index];
  const ticket = plan.tickets[index];
  const gateway = generateKeyPairSync('ed25519');
  const collector = generateKeyPairSync('ed25519');
  const trust = { plan, index, captureKey: collector.publicKey, gatewayKey: gateway.publicKey };
  const artifact = encode({ ...evidence, attempts: [attempt] });
  const binding = {
    namespace,
    planSha256: digest(plan),
    ticketSha256: digest(ticket),
    runId: ticket.runId
  };
  const receipt = signed(
    {
      schema: 'fundlix-fictional-receipt@1',
      ...binding,
      answerSha256: attempt.answerSha256,
      costEvidence: attempt.costEvidence,
      costMicrosUsd: attempt.costMicrosUsd
    },
    gateway.privateKey
  );
  const capture = signed(
    {
      schema: 'fundlix-fictional-capture@1',
      ...binding,
      artifactSha256: hash(artifact),
      receiptSha256: digest(receipt)
    },
    collector.privateKey
  );
  return { bundle: { artifact, receipt, capture }, trust };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { bundle, trust } = fixture();
  const verified = inspect(bundle, trust);
  const negatives = {};
  for (const [label, changes, anchors, expected] of [
    [
      'changedArtifact',
      { artifact: Buffer.concat([bundle.artifact, Buffer.from(' ')]) },
      {},
      'CAPTURE_MISMATCH'
    ],
    ['missingReceipt', { receipt: null }, {}, 'MISSING_RECEIPT'],
    [
      'wrongNamespace',
      { capture: { statement: { namespace: 'operator-capture' } } },
      {},
      'WRONG_NAMESPACE'
    ],
    ['unknownSigner', {}, { captureKey: fixture().trust.captureKey }, 'CAPTURE_MISMATCH'],
    ['wrongGateway', {}, { gatewayKey: fixture().trust.gatewayKey }, 'RECEIPT_MISMATCH']
  ]) {
    try {
      inspect({ ...bundle, ...changes }, { ...trust, ...anchors });
    } catch (error) {
      if (error.message !== expected) throw error;
      negatives[label] = expected;
    }
    check(negatives[label] === expected, 'UNEXPECTED_ACCEPTANCE');
  }
  process.stdout.write(selectionJson({ verified, negatives }));
}
