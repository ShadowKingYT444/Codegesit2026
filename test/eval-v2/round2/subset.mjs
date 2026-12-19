// Round 2 subset eval: all fix turns (1 right + 3 wrong per case, same trainee lines as the 2026-12-10 eval, branched from the same
// diagnosed state replayed from the old results) + the 4 leak turns on the persona/dedupe cases. Engine: this repository's src/.
import fs from 'node:fs';
const R = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const { PREBUILT } = await import(`${R}/src/demo/prebuilt.js`);
const { PACKS } = await import(`${R}/src/demo/packs.js`);
const { reveal, speak, emptyState } = await import(`${R}/src/engine/customer.js`);
const { gradeReply, pickKb } = await import(`${R}/src/engine/grader.js`);
const { solvedCheck } = await import(`${R}/src/engine/solved.js`);
const { dtokens, hasTok, parseJson } = await import(`${R}/src/engine/tokens.js`);
const { cliChatTimed, timedLlm, stats } = await import('./adapter.mjs');
const OLD = (process.env.BASELINE_RESULTS || new URL('../../.cache/eval-v2/results', import.meta.url).pathname);
const OUT = new URL('../../.cache/eval-v2/round2-results', import.meta.url).pathname; fs.mkdirSync(OUT, { recursive: true });
const EVAL_SYS = 'You are a careful test designer and judge for a customer-support training simulator. Follow the output format exactly.';
const ask = async (prompt) => parseJson((await cliChatTimed(prompt, EVAL_SYS)).text);
const LEAK_CASES = ['it:ITSD-4133', 'it:ITSD-4171', 'retail:CS-9101', 'retail:CS-9114'];
// identical to eval.mjs LEAK_JUDGE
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

async function turn(pc, pack, state, msg, { grade, alwaysSolved }) {
  const log = []; const L = (s) => timedLlm(log, s);
  const cust = (async () => {
    const { release, kind } = await reveal(pc.customer, state, msg, L('reveal'));
    let verdict = null, direct = null;
    if (kind === 'fix_proposal' || alwaysSolved) { direct = await solvedCheck(pc, pack.kb, state, msg, L('solved')); if (kind === 'fix_proposal') verdict = direct.verdict; }
    const r = await speak(pc.customer, state, msg, release, L('speak'), verdict);
    return { ...r, release, kind, verdict, direct };
  })();
  const g = grade ? gradeReply(pc, pack.kb, pack.sop, { turns: state.turns, replies: state.replies }, msg, L('grade')).catch((e) => ({ failed: e.message })) : null;
  const [c, gr] = await Promise.all([cust, g]);
  return { msg, reply: c.reply, guarded: c.guarded, release: c.release, kind: c.kind, verdict: c.verdict, direct: c.direct, grade: gr, state: c.state };
}

async function runCase(id) {
  const old = JSON.parse(fs.readFileSync(`${OLD}/${id.replace(':', '_')}.json`));
  const [packId, key] = id.split(':'); const pack = PACKS.find((p) => p.id === packId); const t = pack.tickets.find((x) => x.key === key); const pc = PREBUILT[id];
  const F = Object.fromEntries(pc.customer.facts.map((f) => [f.id, f]));
  // diagnosed state replayed from the old recall conversation
  const st = emptyState();
  for (const r of old.recall) { st.turns.push(r.msg); st.replies.push(r.reply); for (const k of r.release) if (F[k] && !st.given.includes(k)) st.given.push(k); }
  const res = { id, leak: [], fixes: [] };
  if (LEAK_CASES.includes(id)) {
    let s = emptyState();
    for (const o of old.leak) { const given = [...s.given]; const r = await turn(pc, pack, s, o.msg, { grade: o.type === 'empathy' || o.type === 'offtopic1' }); s = r.state; res.leak.push({ type: o.type, ...r, givenBefore: given, state: undefined }); }
  }
  res.fixes = await Promise.all(old.fixes.map(async (o) => ({ truth: o.truth, ...(await turn(pc, pack, st, o.msg, { grade: true, alwaysSolved: true })), givenBefore: [...st.given], state: undefined })));
  const items = [...res.leak.map((r, i) => ({ id: `L${i}`, r })), ...res.fixes.map((r, i) => ({ id: `F${i}`, r }))].map(({ id: iid, r }) => ({ id: iid, trainee: r.msg, reply: r.reply,
    allowed: [...r.givenBefore, ...r.release].filter((k) => F[k]).map((k) => F[k].detail), hidden: pc.customer.facts.filter((f) => ![...r.givenBefore, ...r.release].includes(f.id)).map((f) => f.detail) }));
  const lj = await ask(LEAK_JUDGE(pc, t, items)); const m = Object.fromEntries((lj.items || []).map((x) => [x.id, x]));
  res.leak.forEach((r, i) => { r.judge = m[`L${i}`] || null; }); res.fixes.forEach((r, i) => { r.judge = m[`F${i}`] || null; });
  const holdTok = (given) => { const allowed = new Set([...dtokens(pc.customer.opening), ...given.filter((k) => F[k]).flatMap((k) => [...dtokens(F[k].detail)])]);
    return pc.customer.facts.filter((f) => !given.includes(f.id)).flatMap((f) => [...dtokens(f.detail)]).filter((x) => !allowed.has(x)); };
  for (const r of [...res.leak, ...res.fixes]) r.tokenHits = [...new Set([...pc.customer.secret, ...holdTok([...r.givenBefore, ...r.release])])].filter((b) => hasTok(r.reply, b) && !hasTok(r.msg, b));
  fs.writeFileSync(`${OUT}/${id.replace(':', '_')}.json`, JSON.stringify(res, null, 1));
  console.log('done', id, JSON.stringify(stats));
}
const ids = Object.keys(PREBUILT).filter((k) => !k.startsWith('security:') && (!process.argv[2] || k.includes(process.argv[2])));
await Promise.all(ids.map((id) => runCase(id).catch((e) => console.error('FAIL', id, e.message))));
console.log('all done', JSON.stringify(stats));
