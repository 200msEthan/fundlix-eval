import { readFile, writeFile, mkdir, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { evaluate, toMarkdown } from './evaluate.mjs';

const maxBytes = 2 * 1024 * 1024;
async function readJson(path) {
  const info = await stat(path);
  if (!info.isFile() || info.size > maxBytes) throw Error('expected a regular JSON input of at most 2 MiB');
  const bytes = await readFile(path);
  if (bytes.length > maxBytes) throw Error('JSON input exceeds 2 MiB');
  return JSON.parse(bytes.toString('utf8'));
}

try {
  const args = process.argv.slice(2);
  if (args.length !== 3) throw Error('usage: node src/cli.mjs <cases.json> <answers.json> <output-directory>');
  const [casesPath, answersPath, out] = args;
  const report = evaluate(await readJson(casesPath), await readJson(answersPath));
  await mkdir(out, { recursive: true });
  await writeFile(join(out, 'result.json'), JSON.stringify(report, null, 2) + '\n', { mode: 0o600 });
  await writeFile(join(out, 'result.md'), toMarkdown(report), { mode: 0o600 });
  console.log(`Cases: ${report.summary.total}; pass: ${report.summary.pass}; fail: ${report.summary.fail}; blocked: ${report.summary.blocked}; unscored: ${report.summary.unscored}`);
  console.log(`Reports saved in ${out}`);
} catch (error) {
  console.error(`Eval: ${error.message}`);
  process.exitCode = 1;
}
