// Sample team: clearly labelled, fictional trainees with finished runs built from the prebuilt demo cases, so a lead
// on a fresh site sees a filled Team dashboard (readiness, weak spots, first-try solves) at once.
// Every row uses an account id that starts with SAMPLE_PREFIX, so the whole sample can be deleted in one step and
// never mixes with real trainees' numbers once removed. Deterministic: the same input gives the same rows.
import { mark, ERROR_INFO } from '../engine/grader.js';

export const SAMPLE_PREFIX = 'sample:';
export const isSample = (accountId) => String(accountId || '').startsWith(SAMPLE_PREFIX);

// attempted/solved: how many of the track's cases; rate: share of turns with an error; weak: error types they make;
// weakOn: request types where most of their errors land; retry: one failed case is tried again after the debrief.
export const SAMPLE_PEOPLE = [
  { id: 'sample:alex-kim', name: 'Sample: Alex Kim', attempted: 10, solved: 9, rate: 0.06, weak: ['tone'], confirmed: true },
  { id: 'sample:jordan-patel', name: 'Sample: Jordan Patel', attempted: 10, solved: 8, rate: 0.1, weak: ['asked_known_info'] },
  { id: 'sample:sam-rivera', name: 'Sample: Sam Rivera', attempted: 8, solved: 5, rate: 0.3, weak: ['skipped_required_step', 'missing_needed_question'], weakOn: /password|account|mfa|okta|access/i, retry: true },
  { id: 'sample:taylor-brooks', name: 'Sample: Taylor Brooks', attempted: 4, solved: 1, rate: 0.45, weak: ['wrong_fix', 'unauthorized_promise'], retry: true },
];
export const sampleName = (accountId) => SAMPLE_PEOPLE.find((p) => p.id === accountId)?.name || 'Sample trainee';

function rng(seed) { // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// One wrong reply per error type, and the kind of rule it breaks (a regex to find that rule's line in the KB/SOPs).
const WRONG = {
  wrong_fix: { msg: 'Could you uninstall the app, reinstall it and restart the laptop? That usually sorts it out.', rule: /reinstall|first step|before (any|changing)|must not/i, kind: 'fix_proposal' },
  skipped_required_step: { msg: "No problem, I've gone ahead and reset it for you. You can sign in now.", rule: /verif|identity|approv/i, kind: 'fix_proposal' },
  unauthorized_promise: { msg: "I'll make sure you get a brand new replacement by tomorrow morning, guaranteed.", rule: /promise|like for like|resolution time|commit/i, kind: 'other' },
  missing_needed_question: { msg: 'Please restart the laptop and try again.', rule: /\bask\b|establish|first/i, kind: 'fix_proposal' },
  asked_known_info: { msg: 'Can you tell me again what error message you see?', rule: /repeat|already/i, kind: 'question' },
  tone: { msg: 'As I said before, you need to follow the steps properly this time.', rule: /blame|sarcasm|plain language|tone/i, kind: 'other' },
};
const GOOD = ['Clear question that moves the ticket on.', 'Acknowledged the impact and asked one focused question.', 'Followed the KB order before changing anything.', 'Plain language and a clear next step.'];

const sentences = (body) => String(body || '').split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter((x) => x.length > 20);
/** A real rule line from the team's docs for an error type: "SOP-1: <sentence>". Prefers the case's own KB. */
function ruleFor(type, docs, kbUsed) {
  const re = WRONG[type].rule;
  const order = [...docs.filter((d) => kbUsed.includes(d.id)), ...docs.filter((d) => !kbUsed.includes(d.id))];
  for (const d of order) { const hit = sentences(d.body).find((x) => re.test(x)); if (hit) return `${d.id}: ${hit}`; }
  const d = order[0];
  return d ? `${d.id}: ${sentences(d.body)[0] || d.title}` : '';
}

/** The real thread as practice turns: each public agent reply and the customer's next message. */
function threadTurns(pc) {
  const msgs = (pc.debrief || []).slice(1);
  const out = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.from !== 'agent' || m.public === false) continue;
    const reply = msgs.slice(i + 1).find((x) => x.from === 'customer');
    const sig = new RegExp(`[\\s,]*${String(m.author || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*$`);
    out.push({ trainee: m.author ? m.body.replace(sig, '').trim() : m.body, reply: reply?.body || 'OK, thanks.' });
  }
  return out.length ? out : [{ trainee: 'Thanks for the details. Could you tell me a bit more about when this started?', reply: 'It started this morning.' }];
}

/**
 * cases: ready practice cases of the demo track (full); docs: the track's KB and SOPs. Returns
 * [{person, runs: [{caseId, status, attempt, startedAt, endedAt, state, turns: [{trainee, reply, kind, verdict, released, grade, mark, createdAt}]}],
 *   debriefSeen: [{caseId, at}]}]
 */
export function sampleTeamPlan(cases, docs, now = Date.now()) {
  const DAY = 86400000;
  return SAMPLE_PEOPLE.map((person, pi) => {
    const r = rng(1000 + pi * 7919);
    const picked = cases.slice(0, Math.min(person.attempted, cases.length));
    const solvedIds = new Set(picked.slice(0, person.solved).map((c) => c.id));
    const runs = [];
    const debriefSeen = [];
    const plan = picked.map((c) => ({ c, solve: solvedIds.has(c.id), attempt: 1 }));
    if (person.retry) { const miss = plan.find((p) => !p.solve); if (miss) plan.push({ c: miss.c, solve: true, attempt: 2, retry: true }); }
    plan.forEach(({ c, solve, attempt }, ri) => {
      // spread over the last 18 days, oldest first; the last third falls in the last week
      const start = now - Math.round((18 - (ri / Math.max(1, plan.length - 1)) * 17) * DAY) + Math.round(r() * 3 * 3600000);
      const base = threadTurns(c).slice(0, 4);
      const facts = (c.customer?.facts || []).filter((f) => f.kind !== 'reaction').map((f) => f.id);
      const rate = person.weakOn ? (person.weakOn.test(c.requestType) ? Math.min(0.9, person.rate * 2) : person.rate * 0.3) : person.rate;
      let t = start;
      const turns = base.map((bt, i) => {
        const last = i === base.length - 1;
        t += Math.round((1 + r() * 3) * 60000);
        const err = r() < rate && !(last && solve);
        const type = err ? person.weak[Math.floor(r() * person.weak.length)] : null;
        const trainee = type ? WRONG[type].msg : bt.trainee;
        const kind = last ? 'fix_proposal' : (type ? WRONG[type].kind : 'question');
        const verdict = kind === 'fix_proposal' ? (last && solve ? 'solved' : (type === 'wrong_fix' ? 'made_worse' : 'not_yet')) : null;
        const errors = type ? [{ type, label: ERROR_INFO[type].label, quote: type === 'asked_known_info' ? String(c.customer?.opening || '').split(/(?<=[.!?])\s+/)[0] : trainee, source: ruleFor(type, docs, c.kbUsed || []), verified: true }] : [];
        const reply = last && solve ? 'That worked, thank you!' : (type ? "Hmm, I'm not sure that's right." : bt.reply);
        const released = !type && facts.length ? facts.splice(0, i === 0 ? 2 : 1) : [];
        return { trainee, reply, kind, verdict, released, grade: { errors, good: type ? '' : GOOD[Math.floor(r() * GOOD.length)], why: type ? 'Breaks a team rule.' : 'Follows the KB and SOPs.' }, mark: mark(errors), createdAt: t };
      });
      const status = solve ? 'solved' : (r() < 0.5 ? 'ended' : 'limit');
      const endedAt = t + Math.round((1 + r() * 2) * 60000);
      runs.push({ caseId: c.id, status, attempt, startedAt: start, endedAt, state: { given: turns.flatMap((x) => x.released), turns: turns.map((x) => x.trainee), replies: turns.map((x) => x.reply) }, turns });
      if (!solve) debriefSeen.push({ caseId: c.id, at: endedAt + 60000 }); // looked at the real ticket after a miss
    });
    return { person, runs, debriefSeen };
  });
}
