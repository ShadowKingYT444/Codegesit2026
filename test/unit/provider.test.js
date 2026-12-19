// The model provider switch: Forge LLMs by default, or an OpenAI-compatible API (a free Gemini or Groq key).
import test from 'node:test';
import assert from 'node:assert/strict';
import { providerFromEnv, providerInfo, openAiLlm, ProviderError, ALLOWED_HOSTS } from '../../src/engine/provider.js';
import fs from 'node:fs';

const okRes = (body) => ({ ok: true, status: 200, headers: new Map(), json: async () => body, text: async () => JSON.stringify(body) });
const errRes = (status, text = '', headers = {}) => ({ ok: false, status, headers: new Map(Object.entries(headers)), json: async () => ({}), text: async () => text });

test('providerFromEnv: Forge LLMs when nothing is set', () => {
  assert.equal(providerFromEnv({}).kind, 'forge');
  assert.equal(providerFromEnv({ LLM_PROVIDER: 'forge' }).kind, 'forge');
});

test('providerFromEnv: gemini and groq presets, model overrides, fast defaults to strong', () => {
  const g = providerFromEnv({ LLM_PROVIDER: 'gemini', LLM_API_KEY: 'k' });
  assert.equal(g.kind, 'openai');
  assert.equal(g.baseUrl, 'https://generativelanguage.googleapis.com/v1beta/openai');
  assert.equal(g.fast, g.strong);
  const q = providerFromEnv({ LLM_PROVIDER: 'GROQ', LLM_API_KEY: 'k', LLM_MODEL: 'm1', LLM_FAST_MODEL: 'm2' });
  assert.deepEqual([q.baseUrl, q.strong, q.fast], ['https://api.groq.com/openai/v1', 'm1', 'm2']);
});

test('providerFromEnv: clear messages for a missing key, an unknown provider and a host the manifest does not allow', () => {
  assert.throws(() => providerFromEnv({ LLM_PROVIDER: 'gemini' }), /LLM_API_KEY is not set/);
  assert.throws(() => providerFromEnv({ LLM_PROVIDER: 'nope', LLM_API_KEY: 'k' }), /not known/);
  assert.throws(() => providerFromEnv({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k', LLM_MODEL: 'x', LLM_BASE_URL: 'https://evil.example.com/v1' }), /not in the app's allowed hosts/);
  assert.throws(() => providerFromEnv({ LLM_PROVIDER: 'openai', LLM_API_KEY: 'k', LLM_MODEL: 'x', LLM_BASE_URL: 'http://api.groq.com/openai/v1' }), /https/);
});

test('providerInfo never includes the key', () => {
  const p = providerFromEnv({ LLM_PROVIDER: 'groq', LLM_API_KEY: 'secret-key-123' });
  assert.ok(!JSON.stringify(providerInfo(p)).includes('secret-key-123'));
  assert.equal(providerInfo(p).host, 'api.groq.com');
});

test('ALLOWED_HOSTS match manifest.yml permissions.external.fetch.backend', () => {
  const m = fs.readFileSync(new URL('../../manifest.yml', import.meta.url), 'utf8');
  const listed = [...m.matchAll(/address: https:\/\/([\w.-]+)/g)].map((x) => x[1]).sort();
  assert.deepEqual(listed, [...ALLOWED_HOSTS].sort());
});

test('openAiLlm: text call shape, bearer key, usage counted', async () => {
  const seen = [];
  const llm = openAiLlm(async (url, init) => { seen.push({ url, init }); return okRes({ choices: [{ message: { content: 'Hello' } }], usage: { prompt_tokens: 12, completion_tokens: 3 } }); }, { baseUrl: 'https://api.groq.com/openai/v1', apiKey: 'k1', model: 'm' });
  assert.equal(await llm.text('sys', 'hi'), 'Hello');
  assert.equal(seen[0].url, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(seen[0].init.headers.Authorization, 'Bearer k1');
  const body = JSON.parse(seen[0].init.body);
  assert.equal(body.model, 'm');
  assert.deepEqual(body.messages.map((x) => x.role), ['system', 'user']);
  assert.deepEqual(llm.usage, { calls: 1, input: 12, output: 3 });
});

test('openAiLlm: json() reads a forced tool call (string or object arguments)', async () => {
  let n = 0;
  const llm = openAiLlm(async (url, init) => {
    const b = JSON.parse(init.body);
    assert.equal(b.tool_choice.function.name, 'answer');
    n++;
    return okRes({ choices: [{ message: { tool_calls: [{ function: { name: 'answer', arguments: n === 1 ? '{"release":["h1"]}' : { release: ['h2'] } } }] } }] });
  }, { baseUrl: 'https://x', apiKey: 'k', model: 'm' });
  assert.deepEqual(await llm.json('s', 'p', { type: 'object' }), { release: ['h1'] });
  assert.deepEqual(await llm.json('s', 'p', { type: 'object' }), { release: ['h2'] });
});

test('openAiLlm: json() falls back to JSON in text when the API rejects tools, and stays on text', async () => {
  const bodies = [];
  const llm = openAiLlm(async (url, init) => {
    const b = JSON.parse(init.body); bodies.push(b);
    if (b.tools) return errRes(400, 'tools not supported');
    return okRes({ choices: [{ message: { content: 'Here: ```json\n{"verdict":"solved"}\n```' } }] });
  }, { baseUrl: 'https://x', apiKey: 'k', model: 'm' });
  assert.deepEqual(await llm.json('s', 'p', { type: 'object' }), { verdict: 'solved' });
  assert.deepEqual(await llm.json('s', 'p', { type: 'object' }), { verdict: 'solved' });
  assert.equal(bodies.filter((b) => b.tools).length, 1, 'tools tried once');
  assert.match(bodies[1].messages[1].content, /JSON schema/);
});

test('openAiLlm: one retry on 429, capped wait; a second 429 gives a plain rate-limit message', async () => {
  const waits = [];
  let n = 0;
  const llm = openAiLlm(async () => { n++; return n === 1 ? errRes(429, 'slow down', { 'retry-after': '30' }) : okRes({ choices: [{ message: { content: 'ok' } }] }); }, { baseUrl: 'https://x', apiKey: 'k', model: 'm', sleepFn: async (ms) => waits.push(ms) });
  assert.equal(await llm.text('s', 'p'), 'ok');
  assert.deepEqual(waits, [4000], 'waits at most 4 s even when the API asks for 30 s');
  const busy = openAiLlm(async () => errRes(429), { baseUrl: 'https://x', apiKey: 'k', model: 'm', sleepFn: async () => {} });
  await assert.rejects(busy.text('s', 'p'), (e) => e instanceof ProviderError && /rate limit/.test(e.message));
});

test('openAiLlm: errors never contain the key; 401 says to check the key', async () => {
  const llm = openAiLlm(async () => errRes(401, 'invalid api key'), { baseUrl: 'https://x', apiKey: 'sk-very-secret', model: 'm' });
  await assert.rejects(llm.text('s', 'p'), (e) => /check LLM_API_KEY/.test(e.message) && !e.message.includes('sk-very-secret'));
  const down = openAiLlm(async () => { throw new Error('ECONNRESET'); }, { baseUrl: 'https://x', apiKey: 'sk-very-secret', model: 'm' });
  await assert.rejects(down.text('s', 'p'), (e) => e instanceof ProviderError && !e.message.includes('sk-very-secret'));
});

test('openAiLlm: a slow API times out with a plain message', async () => {
  const llm = openAiLlm((url, init) => new Promise((res, rej) => { init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; rej(e); }); }), { baseUrl: 'https://x', apiKey: 'k', model: 'm', timeoutMs: 50 });
  await assert.rejects(llm.text('s', 'p'), /did not answer within/);
});
