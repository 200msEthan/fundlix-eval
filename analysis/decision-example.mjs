import { pathToFileURL } from 'node:url';
import { demo } from '../pilot/cli.mjs';
import { check, hash, suite } from '../pilot/freeze.mjs';
import { grade } from '../pilot/report.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

export function example(scenario, side) {
  check(['gain', 'regression', 'missing', 'tie'].includes(scenario) &&
    ['single', 'multi'].includes(side), 'USAGE');
  const [frozen, evidence] = demo(side);
  if (scenario !== 'missing') {
    evidence.attempts = frozen.tickets.map(({ caseId, runId }, i) => {
      const gap = suite.evidence[i].group === 'gap';
      const correct = scenario === 'tie' ||
        (scenario === 'regression' ? gap === (side === 'single') : side === 'multi');
      const answer = correct ? suite.book.cases[i].rubric.criteria
        .map(c => c.acceptedLines[0].slice(c.id.length + 1)).join(' | ') : 'incorrect';
      return {
        caseId, runId, status: 'completed', answer, answerSha256: hash(answer),
        latencyMs: null, costMicrosUsd: null, costEvidence: 'unknown',
        handling: caseId === 'truncated' ? 'disclosed' : null
      };
    });
  }
  return grade(frozen, evidence).report;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.stdout.write(selectionJson(example(...process.argv.slice(2))));
