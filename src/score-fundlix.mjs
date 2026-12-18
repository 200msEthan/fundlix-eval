// Offline scoring of the original text returned by Fundlix's public run report CLI.
import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { adaptManifest, readJson } from './native-report-adapter.mjs';
import { evaluate, toMarkdown } from './evaluate.mjs';

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const builtIn = file => fileURLToPath(new URL('../examples/' + file, import.meta.url));

export async function scoreFundlix(casesFile, manifestFile) {
  const { doc: book, sha256: casebookSha256 } = await readJson(casesFile);
  const { answerJson, provenanceJson } = await adaptManifest(manifestFile);
  const source = JSON.parse(provenanceJson);
  const full = evaluate(book, JSON.parse(answerJson)); // also checks schema, versions and original answer status
  const selectedIds = new Set();
  for (const entry of source.records) {
    const c = book.cases.find(c => c.id === entry.caseId);
    if (!c || hash(c.prompt) !== entry.promptSha256) throw Error('SUBMITTED_PROMPT_MISMATCH');
    selectedIds.add(c.id);
  }
  // Scope is the declared submission batch, not every other unused case in the library.
  const results = full.results.filter(r => selectedIds.has(r.caseId));
  const summary = { total: results.length };
  for (const v of ['pass', 'fail', 'blocked', 'unscored']) summary[v] = results.filter(r => r.verdict === v).length;
  const report = { ...full, summary, results };
  const resultJson = JSON.stringify(report, null, 2) + '\n';
  const provenance = { ...source, casebookSha256, resultSha256: hash(resultJson), promptBinding: 'operator-manifest' };
  const explanation = source.sourceType === 'synthetic-fixture'
    ? 'Synthetic CLI report fixture. No model was called.'
    : 'Operator-declared CLI capture. The manifest supplies the submitted prompt identity; this offline score does not attest to a provider call.';
  return { resultJson, provenanceJson: JSON.stringify(provenance, null, 2) + '\n',
    markdown: toMarkdown(report) + '\nSource: ' + explanation + ' Usage: unknown.\n' };
}

async function main(args) {
  if (![0, 2, 3].includes(args.length)) throw Error('USAGE');
  const [cases, manifest, out] = args.length ? args : [builtIn('cases.json'), builtIn('native/manifest.json')];
  const { resultJson, provenanceJson, markdown } = await scoreFundlix(cases, manifest);
  if (out) {
    // Fresh directory only. No original answers or raw report bodies are written here.
    await mkdir(out, { mode: 0o700 });
    for (const [name, body] of [['result.json', resultJson], ['result.md', markdown], ['provenance.json', provenanceJson]]) {
      await writeFile(join(out, name), body, { flag: 'wx', mode: 0o600 });
    }
  }
  process.stdout.write(markdown);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).catch(error => {
    const errorCode = error?.code === 'EEXIST' ? 'OUTPUT_MUST_BE_NEW'
      : /^[A-Z_]+$/.test(error?.message) ? error.message : 'INVALID_INPUT_OR_OUTPUT';
    process.stderr.write('Fundlix Eval: ' + errorCode + (errorCode === 'USAGE' ? ' (node src/score-fundlix.mjs CASES.json MANIFEST.json [NEW_OUTPUT_DIR])' : '') + '\n');
    process.exitCode = 1;
  });
}
