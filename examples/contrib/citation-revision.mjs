// 1 to 128 printable ASCII characters without spaces, for example 2, r2, 2026-01-04 or v1.0+draft/3.
const REVISION = /^[!-~]{1,128}$/;

const isDocumentId = value => typeof value === 'string' && value.trim() !== '';
const isRevision = value => typeof value === 'string' && REVISION.test(value);

/**
 * Compares the document and revision that a claim expects with the metadata of one citation.
 * Both sides are { documentId, revision }. Returns only a reason:
 *   MATCH              the same document and the same revision
 *   REVISION_MISMATCH  the same document in another revision
 *   DOCUMENT_MISMATCH  another document, whatever its revision is
 *   UNKNOWN            something needed for the comparison is missing or outside the grammar
 *
 * A document ID is a string that is not blank. A revision is a label that people choose, so
 * it is opaque: a string of 1 to 128 printable ASCII characters without spaces. Both are
 * compared exactly. "2", "02", "2.0" and "v2" are four revisions, "R2" is not "r2", and the
 * number 2 is not a revision. REVISION_MISMATCH does not say which revision is newer.
 *
 * It reads no source and says nothing about whether the citation supports the answer.
 */
export function compareCitationRevision({ expected, citation } = {}) {
  if (!isDocumentId(expected?.documentId) || !isDocumentId(citation?.documentId)) return { reason: 'UNKNOWN' };
  // Another document is wrong in every revision, so a missing revision does not hide it.
  if (expected.documentId !== citation.documentId) return { reason: 'DOCUMENT_MISMATCH' };
  if (!isRevision(expected.revision) || !isRevision(citation.revision)) return { reason: 'UNKNOWN' };
  return { reason: expected.revision === citation.revision ? 'MATCH' : 'REVISION_MISMATCH' };
}
