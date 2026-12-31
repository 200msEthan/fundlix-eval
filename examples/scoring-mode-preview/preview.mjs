// Shows an author how each case in a casebook will be scored, before any question is sent.
// Read-only and offline: it reads one casebook, and no answer or review verdict exists yet.
import { isMain } from '../../src/is-main.mjs';
import { questions } from '../../src/evaluate.mjs';
import { readLocalJson } from '../../src/read-local-json.mjs';

// The same limit and strict reading as src/cli.mjs, so a file that the CLI refuses gets no preview.
const maxBytes = 2 * 1024 * 1024;

/**
 * Lists the scoring mode of every case, in casebook order, with the counts for each mode.
 *
 * `declaredMode` is null when the rubric has no review declaration; the evaluator then uses
 * `offline`. `ruleScore` says whether the rubric has point criteria. `redLines` is separate,
 * because red lines are checked in every mode, also when there is no rule score.
 *
 * Only case IDs are copied from the casebook. An invalid casebook throws the evaluator's own error.
 */
export function previewScoringModes(casebook) {
  questions(casebook); // validates the whole casebook
  const cases = casebook.cases.map(({ id, rubric }) => {
    const declaredMode = rubric.review?.mode ?? null;
    const effectiveMode = declaredMode ?? 'offline';
    return {
      caseId: id,
      declaredMode,
      effectiveMode,
      ruleScore: rubric.criteria.length > 0,
      semanticReview: effectiveMode !== 'offline',
      redLines: rubric.redLines.length > 0,
    };
  });
  const count = test => cases.filter(test).length;
  return {
    summary: {
      total: cases.length,
      byEffectiveMode: Object.fromEntries(['offline', 'llm', 'both'].map(mode =>
        [mode, count(row => row.effectiveMode === mode)])),
      undeclared: count(row => row.declaredMode === null),
      withoutRuleScore: count(row => !row.ruleScore),
    },
    cases,
  };
}

if (isMain(import.meta)) {
  try {
    const [path = new URL('cases.json', import.meta.url), ...extra] = process.argv.slice(2);
    if (extra.length) throw Error('usage: node examples/scoring-mode-preview/preview.mjs [CASES.json]');
    const casebook = await readLocalJson(path, maxBytes, { rejectDuplicateKeys: true });
    console.log(JSON.stringify(previewScoringModes(casebook), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 2;
  }
}
