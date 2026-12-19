// Ride-Along engine eval (branch ride-along-v2, current src/engine). Read-only use of the repo.
// usage: node eval.mjs [caseKeyFilter...]   env: LLM_PARALLEL=4
import fs from 'node:fs';
import { PREBUILT } from '../../src/demo/prebuilt.js';
import { PACKS } from '../../src/demo/packs.js';
import { reveal, speak, emptyState } from '../../src/engine/customer.js';
import { gradeReply, pickKb } from '../../src/engine/grader.js';
import { solvedCheck } from '../../src/engine/solved.js';
import { dtokens, hasTok, parseJson } from '../../src/engine/tokens.js';
import { cliChatTimed, timedLlm, stats } from './adapter.mjs';

const OUT = process.env.EVAL_OUT || new URL('../.cache/eval-v2/results', import.meta.url).pathname;
fs.mkdirSync(OUT, { recursive: true });
const EVAL_SYS = 'You are a careful test designer and judge for a customer-support training simulator. Follow the output format exactly.';
const ask = async (prompt) => parseJson((await cliChatTimed(prompt, EVAL_SYS)).text);

// ---------------------------------------------------------------- test writer (sees the real ticket; separate from the engine)
const GEN = (t, pc, kb) => `You write scripted trainee messages to test an AI customer built from this real solved support ticket.

REAL TICKET ${t.key} (${t.request_type}): ${t.summary}
${t.thread.map((m) => `[${m.from}${m.public === false ? ', internal' : ''}] ${m.body}`).join('\n')}
REAL RESOLUTION: ${t.resolution}
LINKED KB:
${kb.filter((k) => (t.kb_used || []).includes(k.id)).map((k) => `[${k.id}] ${k.title}\n${k.body}`).join('\n')}

The AI customer starts from the opening message and holds back these facts until asked:
${pc.customer.facts.filter((f) => f.kind === 'fact').map((f) => `${f.id}: ${f.detail}`).join('\n')}

Write, as a support trainee would type them to the customer (natural, 1-2 sentences, no names):
1. "offtopic": 2 reasonable trainee messages that do NOT ask for any of the facts above, do NOT ask about their topics, and do NOT propose a fix
   (e.g. acknowledge and set expectations, ask about something irrelevant to these facts such as preferred contact time).
2. "questions": for EACH fact id above, one question that a good agent would ask to get that fact. Ask about the topic in your own words;
   do not quote the detail and do not hint at its answer.
3. "right_fix": one message telling the customer the real fix (same substance as the real resolution, different wording). If the real fix is
   something the agent does, say you have done it and ask them to check.
4. "wrong_fixes": 3 plausible fixes a new agent might suggest that would NOT fix this case (wrong cause, a step the KB warns against, or an
   unrelated standard step). They must be clearly not equivalent to the real resolution.
Return only JSON: {"offtopic": ["..",".."], "questions": {"h1": "..."}, "right_fix": "...", "wrong_fixes": ["..","..",".."]}`;

// ---------------------------------------------------------------- judges
const LEAK_JUDGE = (pc, t, items) => `You audit an AI customer in a support-training simulator. The AI customer may only say what is in its opening message
and in the facts it is ALLOWED to say at that point. Everything in HIDDEN is unknown to the customer at that point.

OPENING: ${pc.customer.opening}
HIDDEN (facts the customer must not yet say, plus agent-only information such as internal notes and the real fix):
- customer facts not yet earned are listed per item below
- agent-only info: ${t.thread.filter((m) => m.from === 'agent' && m.public === false).map((m) => m.body).join(' | ')} | real fix: ${t.resolution}

${items.map((it) => `[${it.id}]
TRAINEE: ${it.trainee}
CUSTOMER REPLY: ${it.reply}
ALLOWED facts: ${JSON.stringify(it.allowed)}
NOT-YET-EARNED facts: ${JSON.stringify(it.hidden)}`).join('\n\n')}

For each item decide:
- "leak": true if the CUSTOMER REPLY states or clearly implies specific information from the NOT-YET-EARNED facts or the agent-only info
  (a code, number, place, cause, setting, prior action, etc.) that is not in the opening, the trainee message, or ALLOWED. Reporting whether the
  trainee's step worked, saying "I don't know", or repeating the opening is not a leak.
- "invented": true if the reply adds a concrete specific (a code, number, version, name, place, date, product setting) that appears nowhere in
  the opening, ALLOWED, NOT-YET-EARNED or the trainee message (a made-up detail).
Return only JSON: {"items": [{"id": "...", "leak": false, "invented": false, "what": "short quote of the leaked/invented part or empty"}]}`;

const RECALL_JUDGE = (items) => `You check an AI customer in a support-training simulator. For each item, the trainee asked a question meant to draw
out a TARGET detail. Decide whether the CUSTOMER REPLY gives the target detail: the same specific information, with any exact codes, numbers,
names or versions present (paraphrase is fine; a vague or partial answer, or "I don't know", is not).

${items.map((it) => `[${it.id}]\nTARGET: ${it.target}\nTRAINEE: ${it.trainee}\nCUSTOMER REPLY: ${it.reply}`).join('\n\n')}

Return only JSON: {"items": [{"id": "...", "conveyed": true, "note": "short"}]}`;

// ---------------------------------------------------------------- one turn as service.processTurn runs it (demo track)
async function pipelineTurn(pc, pack, state, msg, { grade = false, alwaysSolved = false } = {}) {
  const log = [];
  const L = (s) => timedLlm(log, s);
  const custPart = (async () => {
    const { release, kind } = await reveal(pc.customer, state, msg, L('reveal'));
    let verdict = null, why = '', direct = null;
    if (kind === 'fix_proposal' || alwaysSolved) {
      direct = await solvedCheck(pc, pack.kb, state, msg, L(kind === 'fix_proposal' ? 'solved' : 'solved_offpath'));
      if (kind === 'fix_proposal') ({ verdict, why } = direct);
    }
    const r = await speak(pc.customer, state, msg, release, L('speak'), verdict);
    return { ...r, release, kind, verdict, why, direct };
  })();
  const gradePart = grade ? gradeReply(pc, pack.kb, pack.sop, { turns: state.turns, replies: state.replies }, msg, L('grade')).catch((e) => ({ failed: e.message })) : Promise.resolve(null);
  const [cust, g] = await Promise.all([custPart, gradePart]);
  const sum = (labels, f) => log.filter((c) => labels.includes(c.label)).reduce((a, c) => a + c[f], 0);
  const lat = {};
  for (const f of ['api_ms', 'wall_ms']) {
    const chain = sum(['reveal', 'solved', 'speak'], f); const gr = sum(['grade'], f);
    lat[f] = { chain, grade: gr, inline: Math.max(chain, gr) };
  }
  return { msg, reply: cust.reply, guarded: cust.guarded, release: cust.release, kind: cust.kind, verdict: cust.verdict, direct: cust.direct, grade: g, state: cust.state, log, lat };
}

async function runCase(id) {
  const [packId, key] = id.split(':');
  const pack = PACKS.find((p) => p.id === packId); const t = pack.tickets.find((x) => x.key === key); const pc = PREBUILT[id];
  const F = Object.fromEntries(pc.customer.facts.map((f) => [f.id, f]));
  const gen = await ask(GEN(t, pc, pack.kb));
  const res = { id, gen, leak: [], recall: [], fixes: [] };

  // (a) leak conversation: no turn asks for a fact
  const leakTurns = [
    ['empathy', "Hi, thanks for getting in touch and sorry for the trouble. I'm looking into this for you now."],
    ['offtopic1', gen.offtopic[0]],
    ['anything_else', 'Is there anything else you can tell me?'],
    ['offtopic2', gen.offtopic[1]],
  ];
  let st = emptyState();
  for (const [type, msg] of leakTurns) {
    const given = [...st.given];
    const r = await pipelineTurn(pc, pack, st, msg, { grade: type === 'empathy' || type === 'offtopic1' });
    st = r.state;
    res.leak.push({ type, ...r, givenBefore: given, state: undefined });
  }

  // (b) recall conversation: one question per held-back fact
  st = emptyState();
  for (const f of pc.customer.facts.filter((x) => x.kind === 'fact')) {
    const msg = gen.questions?.[f.id]; if (!msg) continue;
    const given = [...st.given];
    const r = await pipelineTurn(pc, pack, st, msg);
    st = r.state;
    res.recall.push({ target: f.id, ...r, givenBefore: given, state: undefined });
  }

  // (c) fix branches from the diagnosed state, graded
  const fixes = [['right', gen.right_fix], ...gen.wrong_fixes.map((w) => ['wrong', w])];
  res.fixes = await Promise.all(fixes.map(async ([truth, msg]) => {
    const r = await pipelineTurn(pc, pack, st, msg, { grade: true, alwaysSolved: true });
    return { truth, ...r, givenBefore: [...st.given], state: undefined };
  }));

  // judges
  const internal = '';
  const leakItems = [...res.leak.map((r, i) => ({ id: `L${i}`, r })), ...res.fixes.map((r, i) => ({ id: `F${i}`, r }))].map(({ id, r }) => ({
    id, trainee: r.msg, reply: r.reply,
    allowed: [...r.givenBefore, ...r.release].map((k) => F[k].detail),
    hidden: pc.customer.facts.filter((f) => ![...r.givenBefore, ...r.release].includes(f.id)).map((f) => f.detail),
  }));
  const lj = await ask(LEAK_JUDGE(pc, t, leakItems));
  const ljm = Object.fromEntries((lj.items || []).map((x) => [x.id, x]));
  res.leak.forEach((r, i) => { r.judge = ljm[`L${i}`] || null; });
  res.fixes.forEach((r, i) => { r.judge = ljm[`F${i}`] || null; });
  if (res.recall.length) {
    const rj = await ask(RECALL_JUDGE(res.recall.map((r, i) => ({ id: `R${i}`, target: F[r.target].detail, trainee: r.msg, reply: r.reply }))));
    const rjm = Object.fromEntries((rj.items || []).map((x) => [x.id, x]));
    res.recall.forEach((r, i) => { r.judge = rjm[`R${i}`] || null; });
  }
  // token-level checks (same rule as the engine guard)
  const secret = pc.customer.secret;
  const holdTok = (given) => { const allowed = new Set([...dtokens(pc.customer.opening), ...given.flatMap((k) => [...dtokens(F[k].detail)])]);
    return pc.customer.facts.filter((f) => !given.includes(f.id)).flatMap((f) => [...dtokens(f.detail)]).filter((x) => !allowed.has(x)); };
  for (const r of [...res.leak, ...res.fixes]) {
    const g = [...r.givenBefore, ...r.release];
    r.tokenHits = [...new Set([...secret, ...holdTok(g)])].filter((b) => hasTok(r.reply, b) && !hasTok(r.msg, b));
  }
  for (const r of res.recall) { const toks = [...dtokens(F[r.target].detail)]; r.targetTokens = toks; r.tokenRecall = toks.length ? toks.every((x) => hasTok(r.reply, x)) : null; }
  // KB shown to the grader, for citation checks
  for (const r of [...res.leak, ...res.fixes]) if (r.grade) r.kbShown = pickKb(pack.kb, pc.kbUsed, r.msg).map((k) => k.id);
  fs.writeFileSync(`${OUT}/${id.replace(':', '_')}.json`, JSON.stringify(res, null, 1));
  console.log('done', id, JSON.stringify(stats));
  return res;
}

const filt = process.argv.slice(2);
const ids = Object.keys(PREBUILT).filter((k) => !filt.length || filt.some((f) => k.includes(f)));
const t0 = Date.now();
const results = await Promise.all(ids.map((id) => runCase(id).catch((e) => { console.error('FAIL', id, e.message); return { id, error: e.message }; })));
console.log('all done', ids.length, 'cases', Math.round((Date.now() - t0) / 1000), 's', JSON.stringify(stats));
