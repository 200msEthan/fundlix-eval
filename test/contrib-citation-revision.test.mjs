import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCitationRevision } from '../examples/contrib/citation-revision.mjs';

const expected = { documentId: 'fictional-annual-report', revision: 'r2' };
const compare = (citation, wanted = {}) =>
  compareCitationRevision({ expected: { ...expected, ...wanted }, citation: { ...expected, ...citation } });

test('the same document and the exact revision match', () => {
  assert.deepEqual(compare({}), { reason: 'MATCH' });
});

test('a superseded revision of the same document is a revision mismatch', () => {
  assert.deepEqual(compare({ revision: 'r1' }), { reason: 'REVISION_MISMATCH' });
});

test('another document is a document mismatch, with the same, another or no revision', () => {
  for (const revision of ['r2', 'r1', undefined]) {
    assert.deepEqual(compare({ documentId: 'fictional-interim-report', revision }), { reason: 'DOCUMENT_MISMATCH' });
  }
  assert.deepEqual(compare({ documentId: 'Fictional-Annual-Report' }), { reason: 'DOCUMENT_MISMATCH' });
});

test('revisions are opaque: no number, version or case rules', () => {
  const labels = ['2', '02', '2.0', '+2', '2e0', 'v2', 'V2', '2026-01-04', '2026-01-04T00:00:00Z', 'draft/3#b'];
  for (const wanted of labels) {
    for (const cited of labels) {
      assert.deepEqual(compare({ revision: cited }, { revision: wanted }),
        { reason: wanted === cited ? 'MATCH' : 'REVISION_MISMATCH' }, `${wanted} and ${cited}`);
    }
  }
});

test('an omitted or invalid revision is unknown on either side and on both', () => {
  for (const revision of [undefined, null, '', ' ', 'r 2', ' r2', 'r2\n', 'r2\u200b', 'ｒ２', 2, ['r2'], 'r'.repeat(129)]) {
    const label = JSON.stringify(revision);
    assert.deepEqual(compare({ revision }), { reason: 'UNKNOWN' }, `cited ${label}`);
    assert.deepEqual(compare({}, { revision }), { reason: 'UNKNOWN' }, `expected ${label}`);
    assert.deepEqual(compare({ revision }, { revision }), { reason: 'UNKNOWN' }, `both ${label}`);
  }
  const longest = 'r'.repeat(128);
  assert.deepEqual(compare({ revision: longest }, { revision: longest }), { reason: 'MATCH' });
});

test('a missing document ID or side is unknown', () => {
  for (const documentId of [undefined, null, '', '  ', 7]) {
    assert.deepEqual(compare({ documentId }), { reason: 'UNKNOWN' });
    assert.deepEqual(compare({}, { documentId }), { reason: 'UNKNOWN' });
    assert.deepEqual(compare({ documentId }, { documentId }), { reason: 'UNKNOWN' });
  }
  assert.deepEqual(compareCitationRevision(), { reason: 'UNKNOWN' });
  assert.deepEqual(compareCitationRevision({ expected }), { reason: 'UNKNOWN' });
  assert.deepEqual(compareCitationRevision({ expected, citation: null }), { reason: 'UNKNOWN' });
});

test('returns the reason only and leaves its input unchanged', () => {
  const input = Object.freeze({
    expected: Object.freeze({ ...expected }),
    citation: Object.freeze({ ...expected, revision: 'r1', title: 'Fictional report', publishedAt: '2026-01-04' }),
  });
  assert.deepEqual(compareCitationRevision(input), { reason: 'REVISION_MISMATCH' });
});
