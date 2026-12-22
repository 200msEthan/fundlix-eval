import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const states = ['completed', 'pending', 'failed', 'missing'];

/**
 * Counts execution states in a saved fundlix-eval-result@1. Verdicts and points
 * are not read, so an unscored row (null points) is never treated as a zero.
 * Error messages name a row number only: no case ID, answer or failure text.
 */
export function coverage(report) {
  if (report?.schema !== 'fundlix-eval-result@1' || !Array.isArray(report.results)) {
    throw new TypeError('expected a fundlix-eval-result@1 document');
  }
  const counts = Object.fromEntries(states.map(state => [state, 0]));
  const seen = new Set();
  report.results.forEach((row, index) => {
    if (typeof row?.caseId !== 'string' || row.caseId === '') {
      throw new TypeError(`row ${index + 1}: missing case ID`);
    }
    if (seen.has(row.caseId)) throw new TypeError(`row ${index + 1}: duplicate case ID`);
    if (!states.includes(row.status)) throw new TypeError(`row ${index + 1}: unknown execution status`);
    seen.add(row.caseId);
    counts[row.status] += 1;
  });
  return { total: report.results.length, ...counts };
}

function main(args) {
  if (args.length !== 1) throw new TypeError('usage: node examples/contrib/coverage.mjs <result.json>');
  let report;
  try {
    report = JSON.parse(readFileSync(args[0], 'utf8'));
  } catch {
    // A JSON parser error can quote the file, so do not repeat it.
    throw new TypeError('could not read the result file as JSON');
  }
  return JSON.stringify(coverage(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(main(process.argv.slice(2)));
  } catch (error) {
    console.error(`coverage: ${error.message}`);
    process.exitCode = 1;
  }
}
