// Exploratory pattern counts on already-scored originals. Never reclassify a verdict.
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { check, suite } from '../pilot/freeze.mjs';
import { grade } from '../pilot/report.mjs';
import { readJson } from '../src/native-report-adapter.mjs';
import { selectionJson } from '../src/frozen-selection.mjs';

export function equation(caseIndex, answer) {
  if (suite.evidence[caseIndex].group !== 'calculation') return 'other';
  const parts = answer.trim().split('|');
  if (parts.length !== 3 || /[\r\n\v\f\u0085\u2028\u2029]/u.test(answer.trim())) return 'other';
  const basis = parts[1].trim();
  const [valueRule, basisRule] = suite.book.cases[caseIndex].rubric.criteria;
  const formula = basisRule.acceptedLines[0].slice('basis='.length);
  const value = valueRule.acceptedLines[0].slice('value='.length);
  const number = value.match(/^-?\d+(?:\.\d+)?/u)[0];
  if (!basis.startsWith(formula + '=')) return 'other';
  const rhs = basis.slice(formula.length + 1);
  if (rhs === value) return 'withUnit';
  if (rhs === number) return 'numberOnly';
  return 'other';
}

export function diagnose(plan, evidence) {
  const { report } = grade(plan, evidence);
  const originals = new Map(evidence.attempts.map((a) => [a.caseId, a.answer]));
  const categories = { pass: 0, unscored: 0, basisOnly: 0, valueOnly: 0, otherFailure: 0 };
  const equations = {
    basisOnly: { withUnit: 0, numberOnly: 0, other: 0 },
    otherFailure: { withUnit: 0, numberOnly: 0, other: 0 }
  };
  for (const [i, row] of report.rows.entries()) {
    let category;
    if (row.verdict === 'pass') category = 'pass';
    else if (row.verdict === 'unscored') category = 'unscored';
    else if (row.value && row.references && row.basis === false) category = 'basisOnly';
    else if (row.basis && row.references && row.value === false) category = 'valueOnly';
    else category = 'otherFailure';
    categories[category]++;
    if (row.group === 'calculation' && row.basis === false && equations[category])
      equations[category][equation(i, originals.get(row.caseId))]++;
  }
  return { report, counts: { categories, equations } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const paths = process.argv.slice(2);
    check(paths.length === 2 || paths.length === 4, 'USAGE');
    const [plan, evidence] = await Promise.all(
      paths.slice(0, 2).map(async (f) => (await readJson(f)).doc)
    );
    const { report, counts } = diagnose(plan, evidence);
    if (paths.length === 4) {
      const published = (await readJson(paths[2])).doc;
      check(
        published.schema === 'fundlix-model-pilot-public@1' &&
          Object.hasOwn(published.reports, paths[3]) &&
          isDeepStrictEqual(report, published.reports[paths[3]]),
        'REPORT_MISMATCH'
      );
    }
    process.stdout.write(selectionJson(counts));
  } catch (error) {
    console.error(/^[A-Z_]+$/.test(error?.message) ? error.message : 'DIAGNOSTIC_FAILED');
    process.exitCode = 2;
  }
}
