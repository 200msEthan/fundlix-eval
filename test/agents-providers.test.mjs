import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { guard } from '../src/agents-run.mjs';
import {
  adapterEnv,
  credential,
  liveRoute,
  providerStatus,
  upstreamSender
} from '../src/agents-providers.mjs';
const route = (model) => liveRoute([{ model }, { model }]);

test('only fixed providers, exact same model and safe model path components', () => {
  for (const id of [
    'gemini/../x',
    'openai/other/model',
    'deepseek/model?key=x',
    'anthropic/Auto',
    'gemini/UP%2F',
    'openrouter/alpha/..',
    'openrouter/a/b/c',
    'gemini/',
    'unsupported/test',
    'constructor/model'
  ])
    assert.throws(() => route(id));
  assert.equal(route('siliconflow/Qwen/Qwen3-8B').model, 'Qwen/Qwen3-8B');
  assert.throws(() => liveRoute([{ model: 'openai/m' }, { model: 'openai-chat/m' }]), /ONE_MODEL/);
});

test('credentials are selected explicitly without falling back or exposing their contents', () => {
  const r = route('anthropic/m');
  const env = {
    FUNDLIX_EVAL_ANTHROPIC_KEY: 'dedicated-secret',
    ANTHROPIC_API_KEY: 'standard-secret',
    OPENAI_API_KEY: 'unrelated-secret'
  };
  assert.equal(credential(r, false, env), 'dedicated-secret');
  assert.equal(credential(r, true, env), 'standard-secret');
  assert.throws(
    () => credential(r, false, { ANTHROPIC_API_KEY: 'standard-secret' }),
    /FUNDLIX_EVAL_ANTHROPIC_KEY_REQUIRED/
  );
  assert.throws(() => credential(route('deepseek/m'), true, env), /DEEPSEEK_API_KEY_REQUIRED/);
  assert.throws(() => credential(r, true, { ANTHROPIC_API_KEY: 'a\nb' }), /REQUIRED/);
  assert.doesNotMatch(JSON.stringify(providerStatus(env)), /secret/);
  for (const p of providerStatus(env)) {
    const client = adapterEnv(p.protocol, 'http://127.0.0.1:8000', 'temporary', 'evalonly/m');
    assert.equal(client.EVAL_PROTOCOL, p.protocol);
    assert.deepEqual(
      Object.entries(client)
        .filter(([k]) => k.endsWith('KEY'))
        .map(([, v]) => v),
      ['temporary']
    );
    assert.equal(Object.keys(client).length, 4);
  }
});

const hosts = {
  openai: 'api.openai.com',
  'openai-chat': 'api.openai.com',
  anthropic: 'api.anthropic.com',
  gemini: 'generativelanguage.googleapis.com',
  deepseek: 'api.deepseek.com',
  groq: 'api.groq.com',
  dashscope: 'dashscope.aliyuncs.com',
  moonshot: 'api.moonshot.cn',
  mistral: 'api.mistral.ai',
  zhipu: 'open.bigmodel.cn',
  xai: 'api.x.ai',
  openrouter: 'openrouter.ai',
  siliconflow: 'api.siliconflow.cn'
};
test('all provider requests are pinned HTTPS POSTs with only their own auth header', async () => {
  assert.deepEqual(
    providerStatus({})
      .map((p) => p.provider)
      .sort(),
    Object.keys(hosts).sort()
  );
  for (const [provider, host] of Object.entries(hosts)) {
    const r = route(provider + '/Model-X');
    let calls = 0;
    const send = upstreamSender(r, 'test-secret', async (url, opts) => {
      calls++;
      assert.equal(new URL(url).origin, 'https://' + host);
      assert.equal(opts.redirect, 'error');
      assert.equal(opts.method, 'POST');
      assert.doesNotMatch(url + opts.body, /test-secret/);
      const expected = { 'content-type': 'application/json' };
      if (provider === 'anthropic') {
        assert.ok(url.endsWith('/v1/messages'));
        expected['x-api-key'] = 'test-secret';
        expected['anthropic-version'] = '2023-06-01';
      } else if (provider === 'gemini') {
        assert.ok(url.endsWith('/v1beta/models/Model-X:generateContent'));
        expected['x-goog-api-key'] = 'test-secret';
      } else {
        assert.ok(url.endsWith(provider === 'openai' ? '/v1/responses' : '/chat/completions'));
        expected.authorization = 'Bearer test-secret';
      }
      assert.deepEqual(opts.headers, expected);
      return new Response('private upstream error', { status: 429 });
    });
    await assert.rejects(send({}, new AbortController().signal), /^Error: UPSTREAM_FAILED$/);
    assert.equal(calls, 1);
  }
});

const samples = {
  chat: [
    '/v1/chat/completions',
    { authorization: 'Bearer temp' },
    { model: 'fixed', choices: [{ finish_reason: 'stop' }] }
  ],
  anthropic: [
    '/v1/messages',
    { 'x-api-key': 'temp' },
    { model: 'fixed', type: 'message', stop_reason: 'end_turn' }
  ],
  gemini: [
    '/v1beta/models/fixed:streamGenerateContent?alt=sse',
    { 'x-goog-api-key': 'temp' },
    { modelVersion: 'fixed', candidates: [{ finishReason: 'STOP' }] }
  ]
};
for (const [protocol, [path, headers, success]] of Object.entries(samples)) {
  test(
    protocol + ' relay rejects cross-protocol auth, tools, retries, truncation and wrong models',
    async (t) => {
      let reply = success;
      const sent = [];
      const relay = guard(
        'temp',
        'fixed',
        async (body) => {
          sent.push(body);
          return reply;
        },
        protocol
      );
      relay.server.listen(0, '127.0.0.1');
      await once(relay.server, 'listening');
      t.after(() => relay.server.close());
      const request = (body = {}, url = path, auth = headers) =>
        fetch('http://127.0.0.1:' + relay.server.address().port + url, {
          method: 'POST',
          headers: auth,
          body: JSON.stringify({ model: 'fixed', ...body })
        });
      await relay.answer(async () => {
        assert.equal((await request({}, path, {})).status, 403);
        assert.equal((await request({}, '/v1/responses')).status, 403);
        for (const body of [
          { model: 'other' },
          { stream: true },
          { n: 2 },
          { generationConfig: { candidateCount: 2 } },
          { tools: [{}] },
          { functions: [{}] }
        ])
          assert.equal((await request(body)).status, 400);
        const res = await request();
        assert.equal(res.status, 200);
        if (protocol === 'gemini') {
          assert.equal(sent[0].model, undefined);
          assert.match(await res.text(), /^data: .*STOP.*\n\n$/);
        }
        assert.equal((await request()).status, 403);
        return 'answer';
      });
      assert.equal(relay.calls(), 1);
      for (reply of [
        { ...success, model: 'wrong', modelVersion: 'wrong' },
        {
          ...success,
          stop_reason: 'max_tokens',
          choices: [{ finish_reason: 'length' }],
          candidates: [{ finishReason: 'MAX_TOKENS' }]
        }
      ]) {
        await assert.rejects(
          relay.answer(async () => {
            assert.equal((await request()).status, 502);
            return 'fake';
          }),
          /NO_CONFIRMED/
        );
      }
      assert.equal(relay.calls(), 3);
    }
  );
}

test('doctor probes only selected variable names and never represents presence as verification', async () => {
  const { agents } = await import('../src/agents.mjs');
  const report = await agents(['doctor', '--provider-env']);
  assert.equal(report.upstreamVerified, false);
  assert.equal(report.providers.find((p) => p.provider === 'gemini').selectedEnv, 'GEMINI_API_KEY');
  assert.equal(
    report.providers.find((p) => p.provider === 'openai-chat').selectedEnv,
    'OPENAI_API_KEY'
  );
  assert.equal(
    providerStatus({ DEEPSEEK_API_KEY: 'value' }).some((p) => p.credentialPresent),
    false
  );
  assert.equal(
    providerStatus({ DEEPSEEK_API_KEY: 'value' }, true).find((p) => p.provider === 'deepseek')
      .credentialPresent,
    true
  );
  await assert.rejects(agents(['doctor', '--provider-env', 'extra']), /USAGE/);
});
