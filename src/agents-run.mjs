// One disposable gateway per comparison. Only this process holds the upstream credential.
import { createServer } from 'node:http';
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { adapterEnv, authorized, confirmed, liveRoute, payload } from './agents-providers.mjs';
import { isolated, status, version } from './agents-install.mjs';
import { collectCandidate, compareCandidates } from '../integrations/agent-matrix.mjs';

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return '127.0.0.1:' + server.address().port;
}

// Enforce a physical request budget even if an adapter or gateway retries.
export function guard(token, model, send, protocol = 'responses') {
  let slot, calls = 0;
  const server = createServer(async (req, res) => {
    const current = slot;
    try {
      if (!current || current.used || !authorized(req, protocol, model, token)) return res.writeHead(403).end();
      let raw = '';
      req.setEncoding('utf8');
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 1000000) throw Error('TOO_LARGE');
      }
      const body = payload(JSON.parse(raw), protocol, model);
      if (current !== slot || current.used || !body) return res.writeHead(400).end();
      current.used = true;
      calls++;
      const result = await send(body);
      if (!confirmed(result, protocol, model)) throw Error('MODEL_UNCONFIRMED');
      current.confirmed = true;
      // Pinned Magpie consumes Gemini over SSE. Emit one verified event from one JSON call.
      if (protocol === 'gemini')
        res.writeHead(200, { 'content-type': 'text/event-stream' }).end('data: ' + JSON.stringify(result) + '\n\n');
      else res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(result));
    } catch {
      res.writeHead(502).end();
    }
  });
  return { server, calls: () => calls, async answer(run) {
    const current = slot = { used: false, confirmed: false };
    try {
      const text = await run();
      if (!current.confirmed || !text.trim()) throw Error('NO_CONFIRMED_RESPONSE');
      return text.trim();
    } finally { slot = undefined; }
  } };
}

function adapter(script, home, clientEnv, question, signal) {
  return new Promise((resolve, reject) => {
    const child = execFile(process.execPath, [script], {
      signal, cwd: home, timeout: 90000, killSignal: 'SIGKILL', maxBuffer: 200000,
      env: { ...isolated(home), ...clientEnv }
    }, (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin.on('error', reject);
    child.stdin.end(JSON.stringify(question) + '\n');
  });
}

export async function runComparison(pin, book, selection, config, scripts, send) {
  if (!status(pin).enabled) throw Error('AGENTS_DISABLED');
  const { provider, protocol, model } = liveRoute(config.candidates);
  const root = mkdtempSync(join(tmpdir(), 'eval-agents-'));
  const token = randomUUID();
  const controller = new AbortController();
  const relay = guard(token, model, body => {
    controller.signal.throwIfAborted();
    if (!existsSync(pin.marker)) throw Error('AGENTS_DISABLED');
    return send(body, controller.signal);
  }, protocol);
  let child;
  const stop = () => controller.abort();
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  const disabled = () => {
    if (!existsSync(pin.marker)) stop();
  };
  const watcher = setInterval(disabled, 250);
  try {
    const upstream = await listen(relay.server);
    const probe = createServer();
    const addr = await listen(probe);
    await new Promise(resolve => probe.close(resolve));
    const env = { ...isolated(root), MAGPIE_ADDR: addr };
    const dir = join(root, '.config', 'magpie');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const save = (name, data) => writeFileSync(join(dir, name), JSON.stringify(data), { mode: 0o600 });
    save('settings.json', { noAutoUpdate: true, noAccountDiscovery: true, localKey: true });
    save('providers.json', { providers: [{ id: 'evalonly', name: 'evalonly', key: token,
      [protocol]: 'http://' + upstream + (['chat', 'responses'].includes(protocol) ? '/v1' : ''), models: [model] }] });
    const route = 'evalonly/' + model;
    const keys = new Map();
    for (const { id } of config.candidates) {
      const result = execFileSync(pin.file, ['gateway-key', 'issue', '--ttl', '1h', '--name', id,
        '--models', route, '--json'], { env, cwd: root, timeout: 10000, stdio: 'pipe' });
      const { key } = JSON.parse(result);
      if (!key) throw Error('GATEWAY_KEY_FAILED');
      keys.set(id, key);
    }
    child = spawn(pin.file, ['serve'], { env, cwd: root, stdio: 'ignore' });
    await once(child, 'spawn');
    const baseURL = 'http://' + addr + '/v1';
    for (let i = 0; ; i++) {
      controller.signal.throwIfAborted();
      if (i >= 100 || child.exitCode !== null) throw Error('GATEWAY_NOT_READY');
      const response = await fetch(baseURL + '/models', { redirect: 'error',
        headers: { authorization: 'Bearer ' + keys.values().next().value },
        signal: AbortSignal.timeout(500) }).catch(() => null);
      if (response?.ok && (await response.json()).data.some(m => m.id === route)) break;
      await delay(100);
    }
    const captures = [];
    for (const { id } of config.candidates) {
      controller.signal.throwIfAborted();
      captures.push(await collectCandidate(book, selection, config, id, 'operator-capture', question => {
        controller.signal.throwIfAborted();
        const home = mkdtempSync(join(root, 'client-'));
        const client = adapterEnv(protocol, 'http://' + addr, keys.get(id), route);
        return relay.answer(() => adapter(scripts[id], home, client, question, controller.signal));
      }));
    }
    controller.signal.throwIfAborted();
    return { ...compareCandidates(book, selection, config, captures), magpieVersion: version,
      provider, protocol, upstreamCalls: relay.calls() };
  } finally {
    clearInterval(watcher);
    process.off('SIGTERM', stop);
    process.off('SIGINT', stop);
    relay.server.close();
    relay.server.closeAllConnections();
    if (child?.pid && child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit');
      child.kill('SIGKILL');
      await exited;
    }
    rmSync(root, { recursive: true, force: true });
  }
}
