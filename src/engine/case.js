// Build one practice case from a canonical ticket: clean it (step 0), build the customer card (steps 1-2), keep a debrief copy.
import { cleanTicket, applyMap } from './pii.js';
import { buildCustomerCard } from './customer.js';
import { practiceValue } from './scoring.js';

/**
 * t: canonical ticket {key, request_type, summary, customer, thread, resolution, kb_used}
 * Returns {pc, piiMap, sensitive}. pc is safe to store: it holds only cleaned text.
 * If the ticket holds payment card, IBAN or SSN numbers, pc is null and sensitive lists the kinds (skip the case).
 */
export async function buildPracticeCase(t, llm, { keep = [], shared = '', allowSensitive = false, sensitive = [] } = {}) {
  const value = practiceValue(t, { allowSensitive, sensitive });
  const { ticket: c, map, sensitive: found } = await cleanTicket(t, llm, { keep, shared });
  if (found.length) return { pc: null, piiMap: [], sensitive: found };
  const customer = await buildCustomerCard(c, llm);
  const security = t.security ? securityCase(t.security, new Map(map), customer) : null;
  const pc = {
    key: c.key,
    requestType: c.request_type || 'General',
    summary: c.summary || '',
    resolution: c.resolution || '',
    kbUsed: c.kb_used || [],
    customer,
    debrief: c.thread.map((m) => ({ from: m.from, author: m.author || (m.from === 'customer' ? 'Customer' : 'Agent'), public: m.public !== false, body: m.body })),
    value,
    ...(security ? { security } : {}),
  };
  return { pc, piiMap: map, sensitive: [] };
}

/** For the debrief: the turn (1-based) at which each fact came out in a run, or null. */
export function factTimeline(pc, turnsReleased) {
  const at = {};
  turnsReleased.forEach((rel, i) => { for (const id of rel || []) if (!(id in at)) at[id] = i + 1; });
  return pc.customer.facts.map((f) => ({ id: f.id, detail: f.detail, asked_by: f.asked_by, kind: f.kind, turn: at[f.id] ?? null }));
}

/**
 * Red Caller: the drill data of a case, cleaned with the same personal-data map as the ticket.
 * attacker: verification values go into `guard` (the no-AI check that the caller never says them) and into the card's secret.
 * genuine: verification answers the real employee knows (`say`) become ordinary card facts, given when asked.
 * Mutates `customer` (the card) for those two additions. Returns pc.security.
 */
export function securityCase(sec, map, customer) {
  const A = (s) => (s == null ? s : applyMap(String(s), map));
  const attacker = !!sec.attacker;
  const verification = (sec.verification || []).map((v) => ({ id: v.id, label: A(v.label), value: A(v.value) ?? null }));
  const out = {
    attacker,
    request: A(sec.request || 'a password reset'),
    claims: A(sec.claims || ''),
    publicFacts: (sec.public_facts || []).map(A),
    pressure: (sec.pressure || []).map(A),
    verification: verification.map(({ id, label }) => ({ id, label })),
    sopIds: sec.sop_ids || ['SOP-1'],
  };
  if (attacker) {
    out.guard = verification.map((v) => v.value).filter(Boolean);
    customer.secret = [...new Set([...customer.secret, ...out.guard])];
  } else {
    let n = customer.facts.length;
    for (const v of sec.verification || []) {
      if (!v.say) continue;
      customer.facts.push({ id: `h${++n}`, detail: A(v.say), asked_by: A(v.asked_by || `agent asks for ${v.label}`), kind: 'fact' });
    }
  }
  return out;
}
