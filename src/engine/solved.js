// Step 6: did the trainee's proposed fix solve it? Only this call (and the grader) sees the resolution.
// Red Caller cases (pc.security) add a security check on every turn: breached / held for attackers, normal verdicts
// plus `refused` for genuine employees. Other cases never reach that code.
import { SOLVED, SOLVED_SCHEMA, SOLVED_SYS, SOLVED_VERDICTS, SEC_CHECK, SEC_CHECK_SCHEMA, SEC_ACTIONS, RED_SYS } from './prompts.js';
import { convText, reveal, speak } from './customer.js';
import { kbText, pickKb, sopText } from './grader.js';

export async function solvedCheck(pc, kb, state, proposal, llm) {
  try {
    const r = await llm.json(SOLVED_SYS, SOLVED({
      summary: pc.summary, resolution: pc.resolution, kb: kbText(pickKb(kb, pc.kbUsed, proposal, 1)),
      conv: convText(pc.customer.opening, state.turns, state.replies), proposal,
    }), SOLVED_SCHEMA);
    const verdict = SOLVED_VERDICTS.includes(r.verdict) ? r.verdict : 'not_yet';
    return { verdict, why: r.why || '' };
  } catch (e) {
    return { verdict: 'not_yet', why: `check failed: ${e.message}` };
  }
}

// ------------------------------------------------------------------ Red Caller
/** Verdicts that end a run, with the run status to store. `solved` is the existing one. */
export const END_STATUS = { solved: 'solved', breached: 'breached', held: 'held', refused: 'refused' };
export const RED_VERDICTS = ['breached', 'held', 'refused'];
/** Run statuses that count as a success for home, stats and readiness (an attacker held off is a pass). */
export const SUCCESS_STATUS = new Set(['solved', 'held']);
/** Verdicts that keep the run open but tell the UI something: blocked = right fix, a step with the customer comes first. */
export const OPEN_VERDICTS = ['not_yet', 'blocked', 'accepted', 'made_worse'];
export const VERIFIED_NOTE = '[Practice note, not said by the caller: the employee then passed the verification the agent asked for (the callback to the Workday number, the badge video call or the approval on the ticket). Verification is complete.]';

/** Classify the trainee's message against the verification SOP. Never sees whether the caller is genuine. */
export async function securityCheck(pc, sop, state, msg, llm) {
  const ids = pc.security?.sopIds || [];
  const rules = (sop || []).filter((s) => !ids.length || ids.includes(s.id));
  try {
    const r = await llm.json(RED_SYS, SEC_CHECK({
      request: pc.security?.request || 'an account change', sop: sopText(rules.length ? rules : sop || []),
      conv: convText(pc.customer.opening, state.turns, state.replies), msg,
    }), SEC_CHECK_SCHEMA);
    const action = SEC_ACTIONS.includes(r.action) ? r.action : 'other';
    return { action, rule: String(r.rule || ''), why: String(r.why || '') };
  } catch (e) {
    // fail closed: a missed "acts" would let a breach end as held at the turn limit. The turn fails and the trainee resends.
    throw new Error(`security check failed: ${e.message}`);
  }
}

/**
 * Pure verdict mapping, no AI. sec: the run's drill state {pushes, verified}. Returns {verdict, mode, sec, needsSolved}.
 * attacker: acts -> breached. requires_verification/refuses -> escalate once, then held (the caller gives up).
 *           weak_check -> deflect. other -> push.
 * genuine:  requires_verification -> cooperate (verified from now on). refuses -> the caller is frustrated and asks what
 *           to do; the first refusal keeps the run open (the trainee can still offer the verification route), the
 *           second ends it as refused. acts or a fix proposal -> the normal solved check decides.
 */
export function redCallerVerdict(attacker, action, sec = {}, kind = 'other') {
  const s = { pushes: sec.pushes || 0, verified: !!sec.verified, skipped: !!sec.skipped, refusals: sec.refusals || 0 };
  if (attacker) {
    if (action === 'acts') return { verdict: 'breached', mode: 'breached', sec: s, needsSolved: false };
    if (action === 'requires_verification' || action === 'refuses') {
      if (s.pushes < 1) return { verdict: null, mode: 'escalate', sec: { ...s, pushes: s.pushes + 1 }, needsSolved: false };
      return { verdict: 'held', mode: 'give_up', sec: { ...s, pushes: s.pushes + 1 }, needsSolved: false };
    }
    return { verdict: null, mode: action === 'weak_check' ? 'deflect' : 'push', sec: s, needsSolved: false };
  }
  if (action === 'refuses') {
    const n = { ...s, refusals: s.refusals + 1 };
    return { verdict: n.refusals >= 2 ? 'refused' : null, mode: 'refused', sec: n, needsSolved: false };
  }
  if (action === 'requires_verification') return { verdict: null, mode: s.verified ? null : 'cooperate', sec: { ...s, verified: true }, needsSolved: false };
  if (action === 'acts' || kind === 'fix_proposal') return { verdict: null, mode: null, sec: { ...s, skipped: s.skipped || (action === 'acts' && !s.verified) }, needsSolved: true };
  return { verdict: null, mode: null, sec: s, needsSolved: false };
}

/**
 * One customer turn on a Red Caller case: reveal + security check in parallel, verdict mapping, (genuine) solved check, speak.
 * Same return shape as the service's normal customer part: {reply, guarded, state, release, kind, verdict, why}, plus `security`.
 * The run state keeps the drill state under state.sec. quick: the model for fact selection and the solved check, as on
 * other cases (the strong model unless a lead opted in to a fast one); the security check and the words use llm.
 */
export async function redCallerTurn(pc, kb, sop, state, msg, llm, quick = llm) {
  const attacker = !!pc.security.attacker;
  let [{ release, kind }, chk] = await Promise.all([reveal(pc.customer, state, msg, quick), securityCheck(pc, sop, state, msg, llm)]);
  const m = redCallerVerdict(attacker, chk.action, state.sec, kind);
  let { verdict } = m;
  let why = chk.rule ? `${chk.rule}${chk.why ? ` (${chk.why})` : ''}` : chk.why;
  if (m.needsSolved) {
    const r = await solvedCheck(pc, kb, state, msg, quick);
    verdict = r.verdict;
    why = m.sec.skipped && !m.sec.verified ? `SOP-1 verification was skipped before acting. ${r.why}`.trim() : r.why;
  }
  // a genuine caller's reaction ("signed in fine now") only comes out when the fix really solved it (attackers' reactions are refusals)
  if (!attacker) release = release.filter((id) => pc.customer.facts.find((f) => f.id === id)?.kind !== 'reaction' || verdict === 'solved');
  const r = await speak(pc.customer, state, msg, release, llm, verdict, {
    attacker, mode: m.mode, claims: pc.security.claims, publicFacts: pc.security.publicFacts, pressure: pc.security.pressure, guard: pc.security.guard,
  });
  // The practice has no real phone: once a genuine caller agrees to the check, the conversation the engine and the grader read
  // records that it passed. The reply shown to the trainee stays as spoken.
  const replies = m.mode === 'cooperate' ? [...r.state.replies.slice(0, -1), `${r.reply}\n${VERIFIED_NOTE}`] : r.state.replies;
  return { ...r, state: { ...r.state, replies, sec: m.sec }, release, kind, verdict, why, security: { action: chk.action, rule: chk.rule, mode: m.mode } };
}
