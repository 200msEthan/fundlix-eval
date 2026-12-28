import { join } from 'node:path';
import { readJson } from '../../src/native-report-adapter.mjs';

const isDigest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

async function read(directory, name, schema, invalid) {
  let file;
  try {
    file = await readJson(join(directory, name)); // bounded, does not follow a symlink
  } catch (error) {
    if (error?.code === 'ENOENT') throw Error('MISSING_FILE');
    throw Error(error?.message === 'INPUT_NOT_UTF8_JSON' ? invalid : 'UNREADABLE_FILE');
  }
  if (file.doc?.schema !== schema) throw Error(invalid);
  return file;
}

/**
 * Compares the exact bytes of `result.json` in one score directory with the SHA-256 that
 * `provenance.json` records beside it, and with `expectedSha256` when the caller gives one.
 *
 * Returns a status and the digests:
 * - MATCH: every digest agrees.
 * - DIGEST_MISMATCH: `result.json` does not have the recorded digest.
 * - EXPECTED_DIGEST_MISMATCH: the two files agree, but not with `expectedSha256`.
 *
 * Without `expectedSha256`, MATCH is only local consistency: someone who replaces both files
 * also gets MATCH. To notice that, keep the original digest somewhere else and pass it in.
 *
 * When there is nothing to compare, it throws one fixed code, without a path or file content:
 * INVALID_DIRECTORY, INVALID_EXPECTED_DIGEST, MISSING_FILE, UNREADABLE_FILE, INVALID_RESULT,
 * INVALID_PROVENANCE or MISSING_DIGEST. It reads the two files only and never writes.
 */
export async function auditScoreSnapshot(directory, { expectedSha256 = null } = {}) {
  if (typeof directory !== 'string' || !directory) throw Error('INVALID_DIRECTORY');
  if (expectedSha256 !== null && !isDigest(expectedSha256)) throw Error('INVALID_EXPECTED_DIGEST');
  const { sha256: resultSha256 } = await read(directory, 'result.json', 'fundlix-eval-result@1', 'INVALID_RESULT');
  const { doc } = await read(directory, 'provenance.json', 'fundlix-eval-native-provenance@1', 'INVALID_PROVENANCE');
  const recordedSha256 = doc.resultSha256;
  if (!isDigest(recordedSha256)) throw Error('MISSING_DIGEST');
  const status = resultSha256 !== recordedSha256 ? 'DIGEST_MISMATCH'
    : expectedSha256 !== null && resultSha256 !== expectedSha256 ? 'EXPECTED_DIGEST_MISMATCH' : 'MATCH';
  return { status, resultSha256, recordedSha256, expectedSha256 };
}
