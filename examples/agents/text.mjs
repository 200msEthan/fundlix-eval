// Minimal protocol client for wiring checks. It does not implement an Agent.
import { readFileSync } from 'node:fs';
const { prompt } = JSON.parse(readFileSync(0, 'utf8'));
const {
  EVAL_MODEL: model,
  EVAL_PROTOCOL: protocol,
  OPENAI_BASE_URL,
  OPENAI_API_KEY,
  ANTHROPIC_BASE_URL,
  ANTHROPIC_API_KEY,
  GOOGLE_GEMINI_BASE_URL,
  GEMINI_API_KEY
} = process.env;
const messages = [{ role: 'user', content: prompt }];
const clients = {
  responses: [
    OPENAI_BASE_URL + '/responses',
    { authorization: 'Bearer ' + OPENAI_API_KEY },
    { model, input: prompt, store: false },
    (r) =>
      r.output.find((x) => x.type === 'message').content.find((x) => x.type === 'output_text').text
  ],
  chat: [
    OPENAI_BASE_URL + '/chat/completions',
    { authorization: 'Bearer ' + OPENAI_API_KEY },
    { model, messages },
    (r) => r.choices[0].message.content
  ],
  anthropic: [
    ANTHROPIC_BASE_URL + '/v1/messages',
    { 'x-api-key': ANTHROPIC_API_KEY, 'anthropic-version': '2023-06-01' },
    { model, messages, max_tokens: 1024 },
    (r) => r.content.find((x) => x.type === 'text').text
  ],
  gemini: [
    GOOGLE_GEMINI_BASE_URL + '/v1beta/models/' + model + ':generateContent',
    { 'x-goog-api-key': GEMINI_API_KEY },
    { contents: [{ role: 'user', parts: [{ text: prompt }] }] },
    (r) =>
      r.candidates[0].content.parts
        .filter((x) => !x.thought)
        .map((x) => x.text)
        .join('')
  ]
};
const [url, headers, body, extract] = clients[protocol];
if (new URL(url).hostname !== '127.0.0.1') throw Error('LOCAL_GATEWAY_REQUIRED');
const response = await fetch(url, {
  method: 'POST',
  redirect: 'error',
  headers: { ...headers, 'content-type': 'application/json' },
  body: JSON.stringify(body)
});
if (!response.ok) throw Error('GATEWAY_FAILED');
process.stdout.write(extract(await response.json()));
