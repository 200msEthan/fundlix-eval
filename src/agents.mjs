import { createInterface } from 'node:readline/promises';
import { realpathSync, statSync } from 'node:fs';
import { isMain } from './is-main.mjs';
import { enable, installation, remove, status, version } from './agents-install.mjs';
import { planMatrix } from './comparison-matrix.mjs';
import { readJson } from './native-report-adapter.mjs';
import { compareCandidates } from '../integrations/agent-matrix.mjs';
import { runComparison } from './agents-run.mjs';

const usage = `fundlix-eval agents enable|doctor|disable|uninstall
fundlix-eval agents compare BOOK SELECTION MATRIX CAPTURE...   (offline)
fundlix-eval agents compare --live BOOK SELECTION MATRIX ADAPTERS MAX_CALLS
Live runs need trusted local Node adapters, FUNDLIX_EVAL_OPENAI_KEY and separate confirmation.
One non-streaming Responses request per slot. The call limit is not a currency limit.`;

async function confirm(message) {
  if (!process.stdin.isTTY || !process.stderr.isTTY) return false;
  const rl = createInterface({ input: process.stdin, output: process.stderr });
  try { return /^y(es)?$/i.test((await rl.question(message + ' [y/N] ')).trim()); }
  finally { rl.close(); }
}

async function read(path) { return (await readJson(path)).doc; }

export async function agents([command, ...args], ask = confirm) {
  if (!command || ['help', '--help', '-h'].includes(command)) return usage;
  if (command === 'compare' && args.length && args[0] !== '--live') {
    if (args.length < 4) throw Error('USAGE');
    const [book, selection, config, ...captures] = await Promise.all(args.map(read));
    return compareCandidates(book, selection, config, captures);
  }
  const pin = installation();
  const key = process.env.FUNDLIX_EVAL_OPENAI_KEY;
  const doctor = () => ({ ...status(pin), platform: process.platform, arch: process.arch,
    credentialPresent: Boolean(key?.trim()), model: 'specified by live matrix', upstreamVerified: false });
  if (command !== 'compare') {
    if (args.length) throw Error('USAGE');
    if (command === 'enable') await enable(pin);
    else if (command === 'disable' || command === 'uninstall') remove(pin, command === 'uninstall');
    else if (command !== 'doctor') throw Error('USAGE');
    return doctor();
  }

  let live;
  if (args.length) {
    if (args.length !== 6 || args[0] !== '--live') throw Error('USAGE');
    const [book, selection, config, adapters] = await Promise.all(args.slice(1, 5).map(read));
    const plan = planMatrix(book, selection, config);
    const model = plan.candidates[0].model;
    if (!model.startsWith('openai/') || plan.candidates.some(c => c.model !== model))
      throw Error('ONE_OPENAI_MODEL_REQUIRED');
    if (String(plan.plannedResultSlots) !== args[5]) throw Error('MAX_CALLS_MUST_EQUAL_' + plan.plannedResultSlots);
    const scripts = {};
    for (const { id } of plan.candidates) {
      const file = realpathSync(adapters[id]);
      if (!statSync(file).isFile() || !file.endsWith('.mjs')) throw Error('INVALID_ADAPTER');
      scripts[id] = file;
    }
    live = { book, selection, config, scripts, plan, model };
  }

  const state = status(pin);
  if (!state.enabled) {
    const action = state.installed ? '启用已校验的' : '下载并启用约 ' + Math.ceil(pin.size / 1e6) + ' MB 的';
    console.error('Agent 横评默认关闭。安装使用独立目录，不读取已有登录、不修改日常 Agent 配置、不调用模型。');
    if (!await ask(action + ' Magpie ' + version + '？'))
      throw Error('AGENTS_DISABLED: fundlix-eval agents enable');
    await enable(pin);
  }
  if (!live) return 'Magpie ' + version + ' 已启用。尚未调用模型。\n' + usage;
  if (!key?.trim()) throw Error('FUNDLIX_EVAL_OPENAI_KEY_REQUIRED');
  const { book, selection, config, scripts, plan, model } = live;
  console.error('将执行本地脚本，请仅使用可信适配器。', scripts);
  if (!await ask(model + '，' + plan.caseIds.length + ' 题 × ' + plan.candidates.length +
    ' 个 Agent，最多 ' + plan.plannedResultSlots + ' 次请求，按量付费，无金额上限。确认运行？'))
    throw Error('LIVE_NOT_AUTHORIZED');
  return runComparison(pin, book, selection, config, scripts, async (body, signal) => {
    const response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST', redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(75000)]),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (!response.ok) throw Error('UPSTREAM_FAILED');
    return response.json();
  });
}

if (isMain(import.meta)) {
  try {
    const result = await agents(process.argv.slice(2));
    console.log(typeof result === 'string' ? result : JSON.stringify(result, null, 2));
  } catch (error) {
    const message = String(error?.message ?? 'AGENTS_FAILED');
    console.error(message === 'USAGE' ? usage :
      /^[A-Z_0-9]+$/.test(message) || message.startsWith('AGENTS_DISABLED:') ? message : 'AGENTS_FAILED');
    process.exitCode = 2;
  }
}
