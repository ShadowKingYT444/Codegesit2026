// Same CLI call as test/claude-cli.mjs (claude -p --model sonnet --output-format json --system-prompt ... --tools ''),
// plus timing capture. Cache lives in this eval dir; a cache hit replays the timing recorded on the first call.
import fs from 'node:fs'; import { spawn } from 'node:child_process'; import crypto from 'node:crypto';
import { textLlm } from '../../../src/engine/llm.js';
const CACHE = process.env.EVAL_CACHE || new URL('../../.cache/eval-v2/round2-cache', import.meta.url).pathname;
fs.mkdirSync(CACHE, { recursive: true });
let running = 0; const waiters = []; const MAX = Number(process.env.LLM_PARALLEL || 4);
const slot = () => new Promise((r) => { if (running < MAX) { running++; r(); } else waiters.push(r); });
const release = () => { const w = waiters.shift(); if (w) w(); else running--; };
export const stats = { calls: 0, cached: 0, cost: 0, errors: 0 };
export const cliChatTimed = async (prompt, system) => {
  const h = crypto.createHash('sha256').update(system + '\0' + prompt).digest('hex').slice(0, 24);
  const fp = `${CACHE}/${h}.json`;
  if (fs.existsSync(fp)) { stats.cached++; return JSON.parse(fs.readFileSync(fp, 'utf8')); }
  await slot();
  try {
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const rec = await new Promise((res, rej) => {
          const t0 = Date.now();
          const p = spawn(process.env.CLAUDE_BIN || 'claude', ['-p', '--model', 'sonnet', '--output-format', 'json', '--system-prompt', system, '--tools', ''], { cwd: '/tmp' });
          let out = ''; p.stdout.on('data', (d) => (out += d));
          p.on('close', () => {
            try { const j = JSON.parse(out); if (j.is_error) throw new Error(String(j.result).slice(0, 200));
              res({ text: j.result, wall_ms: Date.now() - t0, api_ms: j.duration_api_ms, cost: j.total_cost_usd, model: Object.keys(j.modelUsage || {})[0], out_tokens: j.usage?.output_tokens }); }
            catch (e) { rej(new Error('llm: ' + e.message + ' ' + out.slice(-300))); }
          });
          p.stdin.end(prompt);
        });
        stats.calls++; stats.cost += rec.cost || 0;
        fs.writeFileSync(fp, JSON.stringify(rec));
        return rec;
      } catch (e) { stats.errors++; if (attempt === 2) throw e; }
    }
  } finally { release(); }
};
/** An engine llm whose calls are logged into `log` with a label (per turn, per stage). */
export const timedLlm = (log, label) => textLlm(async (prompt, system) => {
  const r = await cliChatTimed(prompt, system); log.push({ label, wall_ms: r.wall_ms, api_ms: r.api_ms, model: r.model }); return r.text;
});
