import { questions } from '../../src/evaluate.mjs';

// The scorer's own line normalization (src/evaluate.mjs, not exported). The focused test
// checks it against evaluate(), so a change there cannot pass unnoticed.
const normalize = value => value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();

/**
 * Authoring hint for a fundlix-eval-cases@1 casebook: lists each pair of criteria
 * in one case that a single reply line can satisfy. Returns case and criterion IDs
 * only, in casebook order. It does not score, and a warning does not make a rubric invalid.
 */
export function rubricOverlaps(casebook) {
  questions(casebook); // throws on an invalid casebook, as the scorer does
  return casebook.cases.flatMap(({ id: caseId, rubric }) => {
    const criteria = rubric.criteria.map(({ id, acceptedLines }) => ({ id, lines: new Set(acceptedLines.map(normalize)) }));
    return criteria.flatMap((first, index) => criteria.slice(index + 1)
      .filter(second => [...second.lines].some(line => first.lines.has(line)))
      .map(second => ({ caseId, criterionIds: [first.id, second.id] })));
  });
}
