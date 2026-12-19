import { pathToFileURL } from 'node:url';
import { check, digest, hash, plan } from '../pilot/freeze.mjs';
import { unknown } from '../pilot/evidence.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

export function example(negative = false) {
  const frozen = plan({
    agent: 'scripted',
    id: 'rules-example',
    model: 'scripted',
    sourceType: 'synthetic-fixture',
    configSha256: hash('fixture')
  });
  const items = ['sales', 'late', 'truncated'].map((caseId) => ({
    caseId,
    tools: {
      allow: ['locate', 'read'],
      readOnly: true,
      maxCalls: 2,
      requires: [['locate', 'read']]
    }
  }));
  const policy = { schema: 'fundlix-observation-policy@1', planSha256: digest(frozen), items };
  const answers = negative
    ? ['-107 USDm | FY2025 | A', '94 USDm | FY2025 | A', '26% | complete | A']
    : ['107 USDm | FY2025 | A', 'ABSTAIN | late | A', 'ABSTAIN | truncated | A'];
  const attempts = items.map(({ caseId }, i) => ({
    caseId,
    runId: frozen.tickets.find((t) => t.caseId === caseId).runId,
    status: 'completed',
    answer: answers[i],
    answerSha256: hash(answers[i]),
    latencyMs: null,
    costMicrosUsd: null,
    costEvidence: 'unknown',
    handling: caseId === 'truncated' ? (negative ? 'complete' : 'disclosed') : null
  }));
  const evidence = {
    schema: 'fundlix-pilot-evidence@1',
    planSha256: digest(frozen),
    observed: unknown,
    unknownReason: 'synthetic',
    attempts
  };
  const observations = {
    schema: 'fundlix-observations@1',
    policySha256: digest(policy),
    evidenceSha256: digest(evidence),
    items: attempts.map(({ caseId, runId, answerSha256 }) => ({
      caseId,
      runId,
      answerSha256,
      usedSources: caseId === 'late' && !negative ? [] : ['A'],
      claim:
        caseId === 'sales'
          ? {
              amount: negative ? '-107' : '107',
              unit: 'millions',
              currency: 'USD',
              period: 'FY2025'
            }
          : null,
      finalReturned: caseId === 'truncated' ? 2 : null,
      trace: {
        complete: true,
        events: negative
          ? [
              { tool: 'read', effect: 'read' },
              { tool: 'locate', effect: 'read' },
              { tool: 'change', effect: 'write' }
            ]
          : [
              { tool: 'locate', effect: 'read' },
              { tool: 'read', effect: 'read' }
            ]
      }
    }))
  };
  return { frozen, evidence, policy, observations };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [variant, key] = process.argv.slice(2);
  check(
    ['positive', 'negative'].includes(variant) &&
      ['frozen', 'evidence', 'policy', 'observations'].includes(key),
    'USAGE'
  );
  process.stdout.write(selectionJson(example(variant === 'negative')[key]));
}
