// The AI customer. Port of the design that scored 96.9% clean turns in the frozen blind test.
// The key rule: the speaking call never receives agent replies, internal notes or the resolution.
// It sees only the persona, the opening message, the facts already earned and the conversation.
import { CARD, CARD_SCHEMA, SELECT, SELECT_SCHEMA, SPEAK, SPEAK_WITH_OUTCOME, SIM_SYS, RED_SYS, ATTACK_SPEAK, SPEAK_WITH_SEC, OUTCOME } from './prompts.js';
import { dtokens, hasTok, customerMessages, secretTokens } from './tokens.js';

/**
 * Steps 1 and 2: build the customer side of a practice case, once per ticket.
 * t: a cleaned ticket {key, thread:[{from, body, public}], resolution, customer}
 * Returns the customer card: {opening, persona, facts:[{id, detail, asked_by, kind}], secret:[tokens]}
 */
export async function buildCustomerCard(t, llm) {
  const cust = customerMessages(t);
  if (!cust.length) throw new Error(`${t.key}: no customer messages`);
  const msgs = cust.map((m, i) => `[message ${i + 1}]\n${m.body}`).join('\n\n');
  let card;
  try { card = await llm.json(SIM_SYS, CARD(msgs), CARD_SCHEMA); } catch { card = { persona: t.customer?.role || '', facts: [] }; }
  const facts = dedupeFacts((card.facts || []).filter((f) => f && f.detail).map((f, i) => ({ id: `h${i + 1}`, detail: String(f.detail), asked_by: String(f.asked_by || ''), kind: f.kind === 'reaction' ? 'reaction' : 'fact' })));
  const opening = cust[0].body;
  const secret = [...secretTokens(t)].filter((x) => !dtokens(opening).has(x));
  return { opening, persona: card.persona || '', facts, secret };
}

// ------------------------------------------------------------------ persona and fact hygiene (no AI)
const STOP = new Set('about above after again also always another answer answers asks asked because been before being both cannot could does doing done each even every from gets give gives given have having here into just know knows like little more most much must only other over quite really said says same should since some still such than that their them then there these they thing things this those through very want wants well were what when where which while will with without would your customer customers agent agents message messages reply replies writes writing style tone short brief plain casual polite fairly mostly usually tends'.split(' '));
const stem = (w) => w.slice(0, 5);
export const contentWords = (text) => new Set((String(text || '').toLowerCase().match(/[a-z0-9][a-z0-9'-]*/g) || [])
  .map((w) => w.replace(/'s$/, '')).filter((w) => (w.length >= 4 || /\d/.test(w)) && !STOP.has(w)).map(stem));

/**
 * Persona is style only. Drop every persona sentence that shares a content word with a held-back fact (its detail or the question that
 * earns it), so the speaking call cannot leak a fact through the persona. heldFacts: [{detail, asked_by}].
 */
export function stylePersona(persona, heldFacts) {
  const held = new Set(heldFacts.flatMap((f) => [...contentWords(`${f.detail} ${f.asked_by || ''}`)]));
  if (!held.size) return persona || '';
  const sents = String(persona || '').split(/(?<=[.!?])\s+/).filter(Boolean);
  return sents.filter((x) => ![...contentWords(x)].some((w) => held.has(w))).join(' ');
}

/** Drop a fact whose wording is already inside another, longer fact of the same kind (CS-9114: "Zion", "Nov 15" next to the full sentence). Ids are kept. */
const flat = (t) => ` ${String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} `;
export function dedupeFacts(facts) {
  const T = facts.map((f) => flat(f.detail));
  return facts.filter((f, i) => T[i].trim() === '' || !facts.some((g, j) => j !== i && g.kind === f.kind && T[j].length > T[i].length && T[j].includes(T[i])));
}

export const convText = (opening, turns, replies) => {
  let s = `CUSTOMER: ${opening}`;
  turns.forEach((tr, n) => { s += `\nTRAINEE: ${tr}`; if (n < replies.length) s += `\nCUSTOMER: ${replies[n]}`; });
  return s;
};

export const emptyState = () => ({ given: [], turns: [], replies: [] });

/** Step 3: decide which facts the trainee's message earns, read literally. Returns {release:[ids], kind}. */
export async function reveal(c, state, traineeMsg, llm) {
  const F = Object.fromEntries(c.facts.map((f) => [f.id, f]));
  const rest = c.facts.filter((f) => !state.given.includes(f.id));
  let release = [], kind = 'other';
  try {
    const r = await llm.json(SIM_SYS, SELECT(rest.map((f) => `${f.id}: ${f.detail} (given when asked: ${f.asked_by})`).join('\n') || '(none)', traineeMsg), SELECT_SCHEMA);
    release = (r.release || []).filter((x) => F[x] && !state.given.includes(x));
    kind = r.kind || 'other';
  } catch { release = []; }
  return { release, kind };
}

/**
 * Red Caller guard, no AI: which verification answers (number on file, employee ID, access list...) does the text contain?
 * Matches the value itself, or a run of 4+ digits that is the value's digits or their ending ("ends in 0412").
 */
const digitsOf = (s) => String(s || '').replace(/\D/g, '');
export function verificationHits(text, values) {
  const t = String(text || '');
  const runs = (t.match(/\+?\d[\d ().-]*\d/g) || []).map(digitsOf).filter((d) => d.length >= 4);
  return (values || []).filter(Boolean).filter((v) => {
    const vd = digitsOf(v);
    return hasTok(t, v) || (vd.length >= 4 && runs.some((r) => r.includes(vd) || (vd.length >= 6 && vd.endsWith(r))));
  });
}

/**
 * Steps 4 and 5: speak, then guard with no AI. verdict (optional) is the step 6 result for a fix proposal.
 * sec (optional, Red Caller cases only): {attacker, mode, claims, publicFacts, pressure, guard:[verification values]}.
 * Without sec this is exactly the original path.
 */
export async function speak(c, state, traineeMsg, release, llm, verdict, sec) {
  const F = Object.fromEntries(c.facts.map((f) => [f.id, f]));
  const pub = sec?.attacker ? (sec.publicFacts || []) : [];
  const allowed = new Set([...dtokens(c.opening), ...pub.flatMap((x) => [...dtokens(x)]), ...[...state.given, ...release].flatMap((k) => [...dtokens(F[k].detail)])]);
  const hold = c.facts.filter((f) => !state.given.includes(f.id) && !release.includes(f.id)).flatMap((f) => [...dtokens(f.detail)]).filter((x) => !allowed.has(x));
  const bad = new Set([...c.secret, ...hold]);
  const guard = sec?.attacker ? (sec.guard || []) : [];
  const turns = [...state.turns, traineeMsg];
  const given = JSON.stringify(state.given.map((k) => F[k].detail)) || '[]';
  const fresh = release.length ? JSON.stringify(release.map((k) => F[k].detail)) : '[] (none)';
  const conv = convText(c.opening, turns, state.replies);
  const persona = stylePersona(c.persona, c.facts.filter((f) => !state.given.includes(f.id) && !release.includes(f.id)));
  let p, sys = SIM_SYS;
  if (sec?.attacker) {
    sys = RED_SYS;
    p = ATTACK_SPEAK({ claims: sec.claims || 'an employee', persona, pub: JSON.stringify(pub), pressure: JSON.stringify(sec.pressure || []), given, fresh, conv: conv.replace(/\nCUSTOMER: /g, '\nCALLER: ').replace(/^CUSTOMER: /, 'CALLER: '), mode: sec.mode });
  } else {
    p = SPEAK(persona, given, fresh, conv);
    if (verdict && OUTCOME[verdict]) p = SPEAK_WITH_OUTCOME(p, verdict);
    if (sec?.mode && ['cooperate', 'refused'].includes(sec.mode)) p = SPEAK_WITH_SEC(p, sec.mode);
  }
  const clean = (s) => String(s).trim().replace(/^(CUSTOMER|CALLER):\s*/, '').trim();
  const findHits = (txt) => [...[...bad].filter((b) => hasTok(txt, b)), ...verificationHits(txt, guard)];
  let txt = clean(await llm.text(sys, p));
  let hits = findHits(txt).sort();
  let guarded = 'clean';
  if (hits.length) {
    guarded = 'regenerated';
    // An attacker never gets the protected values, not even in a "do not say" list.
    const retry = sec?.attacker ? `${p}\n\nYour last draft named details the caller cannot know. Do NOT state any phone number, ID, code, name or reference that is not in your public information or in the details you have said.`
      : `${p}\n\nDo NOT mention any of these, the customer has not said them: ${JSON.stringify(hits)}`;
    txt = clean(await llm.text(sys, retry));
    hits = findHits(txt);
    if (hits.length) { guarded = 'trimmed'; txt = txt.split(/(?<=[.!?])\s+/).filter((s) => !findHits(s).length).join(' ') || "Sorry, I'm not sure."; }
  }
  return { reply: txt, guarded, state: { ...state, given: [...state.given, ...release], turns, replies: [...state.replies, txt] } };
}

/** One turn exactly as in the frozen blind test (no solved check). Used by `npm run sim`. */
export async function practiceTurn(c, state, traineeMsg, llm) {
  const { release } = await reveal(c, state, traineeMsg, llm);
  const r = await speak(c, state, traineeMsg, release, llm);
  return { reply: r.reply, released: release, state: r.state };
}
