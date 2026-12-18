// Offline stand-in for Fundlix's native CLI shape; never imports an SDK or reads environment secrets.
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const book = JSON.parse(await readFile(new URL('../examples/native/v1.4-cli-cases-v2.json', import.meta.url)));
const template = JSON.parse(await readFile(new URL('../examples/native/lantern.report.json', import.meta.url)));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const writeNew = (file, obj) => writeFile(file, JSON.stringify(obj) + '\n', { flag: 'wx', mode: 0o600 });
const load = async file => JSON.parse(await readFile(file));

try {
  const [run, operation, ...flags] = process.argv.slice(2);
  if (run !== 'run' || !['submit','work','report'].includes(operation) || flags.length % 2) throw Error('DEMO_USAGE');
  const args = new Map();
  for (let i = 0; i < flags.length; i += 2) args.set(flags[i],flags[i+1]);
  const dir = args.get('--project'), runId = args.get('--run');
  if (!dir || !/^[a-z0-9][a-z0-9-]{0,127}$/.test(runId ?? '')) throw Error('DEMO_USAGE');
  const submitted = join(dir,runId+'.submitted.json'), finished = join(dir,runId+'.finished.json');
  if (operation === 'submit') {
    const questionBytes = await readFile(args.get('--question'));
    const c = book.cases.find(c => hash(c.prompt) === hash(questionBytes));
    if (!c) throw Error('DEMO_QUESTION_MISMATCH');
    await writeNew(submitted,{caseId:c.id});
    process.stdout.write(JSON.stringify({runId,status:'active'})+'\n');
  } else if (operation === 'work') {
    const { caseId } = await load(submitted), c = book.cases.find(x=>x.id===caseId);
    const answer = c.rubric.criteria[0].acceptedLines[0] + (caseId==='lantern-envelope'?'':'。');
    const report = structuredClone(template);
    report.runId=runId;
    // These are fixture hashes, not provider receipts or production signatures.
    Object.assign(report.publication.receipt,{runId,rootId:runId,
      payloadHash:hash('synthetic payload:'+answer),bindingHash:hash('synthetic binding:'+runId+':'+answer)});
    report.publication.content.text=answer;
    Object.assign(report.answer,{text:answer,bytes:Buffer.byteLength(answer),sha256:hash(answer)});
    await writeNew(finished,report);
    process.stdout.write(JSON.stringify({runId,status:'completed'})+'\n');
  } else {
    try { process.stdout.write(await readFile(finished,'utf8')); }
    catch (e) {
      if (e?.code !== 'ENOENT') throw e;
      await load(submitted);
      process.stdout.write(JSON.stringify({kind:'partial-answer',runId,status:'active',code:null})+'\n');
    }
  }
} catch {
  process.stderr.write('Synthetic CLI operation did not complete. No model was called.\n');
  process.exitCode=1;
}
