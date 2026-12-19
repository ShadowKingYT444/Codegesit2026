// Where the model runs. Default: Forge LLMs (Claude, hosted by Atlassian, billed to the app owner with no free quota).
// Option: an OpenAI-compatible chat API with the app owner's own key, for example a free Google Gemini or Groq key.
// The key lives in an encrypted Forge environment variable (forge variables set --encrypt LLM_API_KEY ...); it never
// reaches the browser, the database or a log. Only hosts listed in manifest.yml permissions.external.fetch.backend work.
import { parseJson } from './tokens.js';

export const PRESETS = {
  gemini: {
    label: 'Google Gemini API',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    strong: 'gemini-3-flash-preview',
  },
  groq: {
    label: 'Groq',
    baseUrl: 'https://api.groq.com/openai/v1',
    strong: 'openai/gpt-oss-120b',
  },
};
// Must match manifest.yml permissions.external.fetch.backend. A base URL on any other host is refused here, so a
// mistyped variable fails with a clear message instead of a Forge egress error.
export const ALLOWED_HOSTS = ['generativelanguage.googleapis.com', 'api.groq.com'];

/**
 * Read the provider from environment variables. Returns {kind: 'forge'} or
 * {kind: 'openai', name, label, baseUrl, apiKey, strong, fast}. Throws a plain message for a bad setup.
 *   LLM_PROVIDER   forge (default) | gemini | groq | openai (any compatible API on an allowed host)
 *   LLM_API_KEY    the key (set it with --encrypt)
 *   LLM_MODEL      optional: model id for the customer's words and the grade (default: the preset's)
 *   LLM_FAST_MODEL optional: model id for the quick checks (default: LLM_MODEL)
 *   LLM_BASE_URL   optional: override the preset's base URL (host must be allowed)
 */
export function providerFromEnv(env = {}) {
  const name = String(env.LLM_PROVIDER || 'forge').trim().toLowerCase();
  if (name === 'forge' || name === '') return { kind: 'forge', name: 'forge', label: 'Forge LLMs (Atlassian-hosted Claude)' };
  const preset = PRESETS[name] || (name === 'openai' ? { label: 'OpenAI-compatible API', baseUrl: '', strong: '' } : null);
  if (!preset) throw new Error(`LLM_PROVIDER "${name}" is not known. Use forge, gemini, groq or openai.`);
  const baseUrl = String(env.LLM_BASE_URL || preset.baseUrl).replace(/\/+$/, '');
  let host = '';
  try { host = new URL(baseUrl).host; } catch { /* checked below */ }
  if (!host || !baseUrl.startsWith('https://')) throw new Error('LLM_BASE_URL must be an https URL.');
  if (!ALLOWED_HOSTS.includes(host)) throw new Error(`The host ${host} is not in the app's allowed hosts (${ALLOWED_HOSTS.join(', ')}). Add it to manifest.yml permissions.external.fetch.backend and to ALLOWED_HOSTS, then deploy.`);
  const apiKey = String(env.LLM_API_KEY || '').trim();
  if (!apiKey) throw new Error(`LLM_PROVIDER is ${name}, but LLM_API_KEY is not set. Run: forge variables set --encrypt LLM_API_KEY (it asks for the key), then forge deploy.`);
  const strong = String(env.LLM_MODEL || preset.strong || '').trim();
  if (!strong) throw new Error('Set LLM_MODEL to the model id to use.');
  const fast = String(env.LLM_FAST_MODEL || strong).trim();
  return { kind: 'openai', name, label: preset.label, baseUrl, apiKey, strong, fast };
}

/** What the Settings page may show about the provider. Never the key. */
export function providerInfo(p) {
  if (!p || p.kind === 'forge') return { provider: 'forge', providerLabel: 'Forge LLMs (Atlassian-hosted Claude)' };
  return { provider: p.name, providerLabel: p.label, host: new URL(p.baseUrl).host };
}

const textOf = (content) => (typeof content === 'string' ? content : (content || []).map((p) => p.text || '').join(''));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class ProviderError extends Error {
  constructor(message, { status = 0, retryAfterMs = 0 } = {}) { super(message); this.name = 'ProviderError'; this.status = status; this.retryAfterMs = retryAfterMs; }
}

/**
 * An engine llm (same shape as forgeLlm: text, json, usage, model) over an OpenAI-compatible /chat/completions API.
 * fetchFn: @forge/api fetch on Forge, any fetch in tests. json() asks for a forced tool call, like the Forge path; if
 * the API rejects tools, it asks for JSON in plain text and parses it the same way the blind test did.
 * One retry on 429/5xx (waits at most maxRetryWaitMs, so a turn stays inside the 25 s resolver limit).
 */
export function openAiLlm(fetchFn, { baseUrl, apiKey, model, maxTokens = 1500, temperature, timeoutMs = 20000, maxRetryWaitMs = 4000, sleepFn = sleep } = {}) {
  const usage = { calls: 0, input: 0, output: 0 };
  let toolsOk = true;
  const post = async (body) => {
    for (let attempt = 0; ; attempt++) {
      const ctrl = typeof AbortController === 'function' ? new AbortController() : null;
      const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
      let res;
      try {
        res = await fetchFn(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
          body: JSON.stringify({ model, max_tokens: maxTokens, ...(temperature === undefined ? {} : { temperature }), ...body }),
          ...(ctrl ? { signal: ctrl.signal } : {}),
        });
      } catch (e) {
        throw new ProviderError(e?.name === 'AbortError' ? `The model API did not answer within ${Math.round(timeoutMs / 1000)} s.` : `Could not reach the model API: ${e?.message || e}`);
      } finally { if (timer) clearTimeout(timer); }
      if (res.ok) {
        const j = await res.json();
        usage.calls += 1;
        usage.input += j.usage?.prompt_tokens || 0;
        usage.output += j.usage?.completion_tokens || 0;
        return j.choices?.[0]?.message || {};
      }
      const text = await res.text().catch(() => '');
      const ra = Number(res.headers?.get?.('retry-after'));
      const wait = Math.min(maxRetryWaitMs, Number.isFinite(ra) && ra > 0 ? ra * 1000 : 1500);
      if ((res.status === 429 || res.status >= 500) && attempt === 0) { await sleepFn(wait); continue; }
      // never echo the request (it holds the key); the API's own error text is short and safe to keep
      const msg = res.status === 429
        ? 'The free model API is over its rate limit just now. Wait a minute and send the reply again.'
        : res.status === 401 || res.status === 403
          ? 'The model API refused the key. A lead should check LLM_API_KEY (forge variables list).'
          : `The model API answered ${res.status}: ${text.slice(0, 200)}`;
      throw new ProviderError(msg, { status: res.status });
    }
  };
  const messages = (system, prompt) => [{ role: 'system', content: system }, { role: 'user', content: prompt }];
  return {
    usage,
    model,
    async text(system, prompt) { return textOf((await post({ messages: messages(system, prompt) })).content); },
    async json(system, prompt, schema) {
      if (toolsOk && schema) {
        try {
          const msg = await post({
            messages: messages(system, prompt),
            tools: [{ type: 'function', function: { name: 'answer', description: 'Return the answer in the required JSON shape.', parameters: schema } }],
            tool_choice: { type: 'function', function: { name: 'answer' } },
          });
          const tc = msg.tool_calls?.[0];
          if (tc) return typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments;
          return parseJson(textOf(msg.content));
        } catch (e) {
          // some compatible APIs reject a forced tool call; fall back to JSON in text for the rest of this instance
          if (!(e instanceof ProviderError) || e.status !== 400) throw e;
          toolsOk = false;
        }
      }
      const shape = schema ? `\n\nAnswer with only one JSON object that matches this JSON schema, and nothing else:\n${JSON.stringify(schema)}` : '';
      return parseJson(textOf((await post({ messages: messages(system, prompt + shape) })).content));
    },
  };
}
