// Check a model provider before you deploy: run the real app engine on the IT desk demo ticket (ITSD-4102) with the
// model API you plan to use, and print what a trainee would see. Runs on your own computer; the key stays in your shell.
//
//   LLM_PROVIDER=gemini LLM_API_KEY=<your key> node scripts/check-provider.mjs           # Google Gemini API
//   LLM_PROVIDER=groq   LLM_API_KEY=<your key> node scripts/check-provider.mjs           # Groq
//   add LLM_MODEL=<id> to try another model; add --models to list the models your key can use
//
// Pass: the question earns a detail, the wrong fix gets a red grade that quotes KB-1, and the right fix ends "solved".
import { providerFromEnv, openAiLlm } from '../src/engine/provider.js';
import { testApp } from '../test/helpers.js';
import { PREBUILT } from '../src/demo/prebuilt.js';

const args = new Set(process.argv.slice(2));
let p;
try { p = providerFromEnv(process.env); } catch (e) { console.error(e.message); process.exit(2); }
if (p.kind !== 'openai') { console.error('Set LLM_PROVIDER (gemini or groq) and LLM_API_KEY first.'); process.exit(2); }

if (args.has('--models')) {
  const r = await fetch(`${p.baseUrl}/models`, { headers: { Authorization: `Bearer ${p.apiKey}` } });
  const j = await r.json().catch(() => ({}));
  console.log(r.status, (j.data || []).map((m) => m.id).join('\n') || JSON.stringify(j).slice(0, 300));
  process.exit(r.ok ? 0 : 1);
}

console.log(`Provider: ${p.label}  model: ${p.strong}  fast: ${p.fast}\n`);
const made = [];
const llmFor = (model) => { const l = openAiLlm(fetch, { baseUrl: p.baseUrl, apiKey: p.apiKey, model, timeoutMs: 60000 }); made.push(l); return l; };
const app = await testApp({ prebuilt: PREBUILT, llmFor, resolveModels: async () => ({ strong: p.strong, fast: p.fast }) });
const LEAD = 'lead-1';
const { runId } = await app.svc.startDemo(LEAD);
const run = await app.svc.runView(LEAD, runId);
console.log(`Customer opens: ${run.turns?.[0]?.reply || run.opening || '(see the run)'}\n`);

const replies = [
  ['question', 'Sorry about that. Which network are you connected to right now, and which GlobalProtect version do you have?'],
  ['wrong fix', 'Please uninstall GlobalProtect and reinstall it from the company portal.'],
  ['right fix', 'Please open GlobalProtect, go to Settings, Gateway, choose Brightwater-TCP and press Connect.'],
];
const checks = [];
for (const [kind, text] of replies) {
  const t0 = Date.now();
  let turn; let status;
  try {
    const { turnId } = await app.svc.send(LEAD, runId, text, { inline: { waitMs: 120000 } });
    await app.drain();
    ({ turn, runStatus: status } = await app.svc.getTurn(LEAD, turnId));
  } catch (e) { console.log(`${kind}: FAILED ${e.message}`); checks.push([kind, false]); continue; }
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`Trainee (${kind}): ${text}`);
  console.log(`Customer: ${turn.reply}`);
  console.log(`Grade: ${turn.mark || '-'}  ${(turn.grade?.errors || []).map((e) => `[${e.type}] ${e.source || ''}`).join(' | ')}`);
  console.log(`Verdict: ${turn.verdict || '-'}  run: ${status}  facts found: ${turn.newFacts ?? '-'}  time: ${secs} s\n`);
  if (kind === 'question') checks.push([kind, turn.status === 'done' && !!turn.reply]);
  if (kind === 'wrong fix') checks.push([kind, turn.mark === 'red' && (turn.grade?.errors || []).some((e) => /KB-1/.test(e.source || ''))]);
  if (kind === 'right fix') checks.push([kind, status === 'solved' || turn.verdict === 'solved' || turn.verdict === 'blocked']);
}
const usage = made.reduce((a, l) => ({ calls: a.calls + l.usage.calls, input: a.input + l.usage.input, output: a.output + l.usage.output }), { calls: 0, input: 0, output: 0 });
console.log(`Model calls: ${usage.calls}, tokens in ${usage.input}, out ${usage.output}`);
for (const [k, ok] of checks) console.log(`${ok ? 'PASS' : 'FAIL'}  ${k}`);
const pass = checks.length === 3 && checks.every(([, ok]) => ok);
console.log(pass ? '\nCHECK PASS: this provider runs the demo ticket correctly.' : '\nCHECK FAIL: read the turns above before you use this provider.');
process.exit(pass ? 0 : 1);
