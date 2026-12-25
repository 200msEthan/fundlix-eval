import { questions } from '../../src/evaluate.mjs';

// The scorer's own line normalization (src/evaluate.mjs, not exported). The focused test
// checks it against evaluate(), so a change there cannot pass unnoticed.
const normalize = value => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

/**
 * Authoring hint for a fundlix-eval-cases@1 casebook: lists each criterion whose
 * accepted line already stands as a full line in the prompt of the same case, so that
 * copying the line earns the points. Returns case and criterion IDs only, in casebook
 * order. It is not a leakage classifier: hints inside a longer line are not reported.
 * It does not score, and a warning does not make a rubric invalid.
 */
export function promptReferences(casebook) {
  questions(casebook); // throws on an invalid casebook, as the scorer does
  return casebook.cases.flatMap(({ id: caseId, prompt, rubric }) => {
    const promptLines = new Set(prompt.split(/\r\n?|\n/u).map(normalize));
    return rubric.criteria
      .filter(({ acceptedLines }) => acceptedLines.some(line => promptLines.has(normalize(line))))
      .map(({ id }) => ({ caseId, criterionId: id }));
  });
}
