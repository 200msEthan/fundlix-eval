// Explicit opt-in local integration test. No downloads, secrets or provider requests.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import { liveRoute, providerStatus, upstreamSender } from './agents-providers.mjs';
import { runComparison } from './agents-run.mjs';
import { freezeSelection } from './frozen-selection.mjs';

const book = JSON.parse(
  readFileSync(new URL('../examples/native/v1.4-cli-cases-v2.json', import.meta.url))
);
const selection = freezeSelection(
  book,
  {
    schema: 'fundlix-eval-strata@1',
    strata: [{ id: 'demo', count: 1, candidates: ['lantern-envelope'] }]
  },
  'protocol'
);
const script = fileURLToPath(new URL('../examples/agents/text.mjs', import.meta.url));
const text = 'Remaining: 285 tokens';
const message = { role: 'assistant', content: text };
const fixtures = {
  responses: {
    id: 'resp_fixture',
    object: 'response',
    status: 'completed',
    output: [{ type: 'message', role: 'assistant', content: [{ type: 'output_text', text }] }]
  },
  chat: {
    id: 'chatcmpl_fixture',
    object: 'chat.completion',
    choices: [{ index: 0, message, finish_reason: 'stop' }]
  },
  anthropic: {
    id: 'msg_fixture',
    type: 'message',
    role: 'assistant',
    content: [{ type: 'text', text }],
    stop_reason: 'end_turn',
    usage: { input_tokens: 5, output_tokens: 4 }
  },
  gemini: {
    candidates: [{ index: 0, content: { role: 'model', parts: [{ text }] }, finishReason: 'STOP' }]
  }
};
export async function checkProtocols(pin, selected) {
  const routes = providerStatus({}).filter(
    (p) => selected === undefined || p.provider === selected
  );
  if (!routes.length) throw Error('UNSUPPORTED_PROVIDER');
  const checks = [];
  for (const { provider, protocol } of routes) {
    const reply = fixtures[protocol];
    const model = ['openrouter', 'groq', 'siliconflow'].includes(provider)
      ? 'Org/Model-X'
      : provider + '-fixture';
    const candidates = ['a', 'b'].map((id) => ({ id, agent: id, model: provider + '/' + model }));
    const route = liveRoute(candidates);
    const inputs = [];
    const report = await runComparison(
      pin,
      book,
      selection,
      { schema: 'fundlix-eval-matrix-config@1', candidates },
      { a: script, b: script },
      upstreamSender(route, 'fixture-only', async (url, { body, headers }) => {
        assert.equal(url, route.endpoint);
        assert.ok(Object.values(headers).some((value) => value.endsWith('fixture-only')));
        inputs.push(JSON.parse(body));
        return Response.json(
          protocol === 'gemini' ? { ...reply, modelVersion: model } : { ...reply, model }
        );
      })
    );
    assert.equal(inputs.length, 2);
    assert.equal(report.provider, provider);
    assert.equal(report.protocol, protocol);
    assert.equal(report.upstreamCalls, 2);
    assert.equal(report.pairs[0].bothPass, 1);
    for (const input of inputs) assert.ok(JSON.stringify(input).includes(book.cases[0].prompt));
    checks.push({ provider, protocol, fixtureRequests: inputs.length });
  }
  return { sourceType: 'synthetic-fixture', upstreamVerified: false, modelCalls: 0, checks };
}
