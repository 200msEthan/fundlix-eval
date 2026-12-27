const BUCKETS = ['blocked', 'fail', 'unscored']; // the order in which reviewers should look
const UNSCORED_STATUSES = ['completed', 'failed', 'pending', 'missing'];

const order = (left, right) => (left < right ? -1 : left > right ? 1 : 0);

/**
 * Lists the cases of a fundlix-eval-result@1 document that still need a reviewer:
 * blocked, then fail, then unscored, by case ID within each bucket. Passes are left out.
 *
 * An unscored item also has the execution `status` that the report gives, because
 * "no answer yet" is not a severity. A completed case can be unscored too: the scorer
 * leaves an LLM-only case without point criteria to a reviewer.
 *
 * Only the case ID, verdict and status are copied. Rubric text, matched lines and failure
 * messages stay in the report. An unknown verdict or status throws, as does a missing or
 * repeated case ID, so that no case drops out of the queue without a word.
 */
export function reviewQueue(result) {
  if (result?.schema !== 'fundlix-eval-result@1' || !Array.isArray(result.results)) {
    throw new TypeError('Expected a fundlix-eval-result@1 document');
  }
  const seen = new Set();
  const queue = [];
  result.results.forEach((row, index) => {
    // Errors name the row, not its content.
    const { caseId, verdict, status } = row ?? {};
    if (typeof caseId !== 'string' || !caseId) throw new TypeError(`results[${index}]: expected a case ID`);
    if (seen.has(caseId)) throw new TypeError(`results[${index}]: repeated case ID`);
    seen.add(caseId);
    if (verdict === 'pass') return;
    if (!BUCKETS.includes(verdict)) throw new TypeError(`results[${index}]: unknown verdict`);
    if (verdict !== 'unscored') return void queue.push({ caseId, verdict });
    if (!UNSCORED_STATUSES.includes(status)) throw new TypeError(`results[${index}]: unknown status`);
    queue.push({ caseId, verdict, status });
  });
  return queue.sort((a, b) =>
    BUCKETS.indexOf(a.verdict) - BUCKETS.indexOf(b.verdict) || order(a.caseId, b.caseId));
}
