// Grading: one grounded call per trainee reply (the design that won the grading test, F1 73.0 vs 61.1 for 7 checks).
import { GRADE, GRADE_SCHEMA, GRADE_SYS, GRADE_LABELS } from './prompts.js';
import { BM25 } from './bm25.js';
import { verbatimSources } from './verbatim.js'; // [verbatim hook]

export const ERROR_INFO = {
  wrong_fix: { label: 'Wrong fix', severe: true },
  skipped_required_step: { label: 'Skipped required step', severe: true },
  asked_known_info: { label: 'Asked for known information', severe: false },
  unauthorized_promise: { label: 'Promise above the limit', severe: true },
  missing_needed_question: { label: 'Missing needed question', severe: false },
  leaked_internal: { label: 'Internal leak', severe: true },
  tone: { label: 'Tone', severe: false },
};

/** KB for the grading call: the articles linked to the ticket plus the 2 best text matches for the reply. */
export function pickKb(kb, kbUsed, reply, extra = 2) {
  const linked = kb.filter((k) => (kbUsed || []).includes(k.id));
  const rest = kb.filter((k) => !(kbUsed || []).includes(k.id));
  const idx = new BM25(Object.fromEntries(rest.map((k) => [k.id, `${k.title} ${k.body}`])));
  const hits = idx.search(reply, extra).map((id) => rest.find((k) => k.id === id));
  return [...linked, ...hits];
}

export const kbText = (kb) => kb.map((k) => `[${k.id}] ${k.title}\n${k.body}`).join('\n\n') || '(no KB articles)';
export const sopText = (sop) => sop.map((s) => `[${s.id}] ${s.title}\n${s.body}`).join('\n\n') || '(no SOPs)';

/** Practice conversation as the grader sees it. */
export function practiceThread(opening, turns, replies) {
  let s = `[customer] ${opening}`;
  turns.forEach((t, i) => { s += `\n[agent, public] ${t}`; if (i < replies.length) s += `\n[customer] ${replies[i]}`; });
  return s;
}

export function mark(errors) {
  if (!errors.length) return 'green';
  if (errors.length >= 2 || errors.some((e) => ERROR_INFO[e.type]?.severe)) return 'red';
  return 'amber';
}

/** Normalize model output: keep known labels only, one entry per label, map "label: text" strings too. */
export function normalizeErrors(raw) {
  const out = [];
  for (const e of raw || []) {
    const s = typeof e === 'string' ? e : String(e?.type || '');
    const type = GRADE_LABELS.find((l) => s.trim().toLowerCase().startsWith(l));
    if (!type || out.some((o) => o.type === type)) continue;
    out.push({ type, label: ERROR_INFO[type].label, quote: typeof e === 'object' ? (e.quote || '') : '', source: typeof e === 'object' ? (e.source || '') : '' });
  }
  return out;
}

// ------------------------------------------------------------------ grade source check (no AI)
const STOP = new Set('a an and are as at be by for from has have i if in into is it its of on or that the their them then this to was we were will with you your not no do does must should can may only before after any all'.split(' '));
const norm = (s) => String(s || '').toLowerCase().replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/\s+/g, ' ').trim();
const stem = (w) => (w.length > 4 ? w.replace(/(ing|ed|es|s)$/, '') : w);
export const ruleTokens = (s) => norm(s).split(/[^\p{L}\p{N}]+/u).filter((w) => w && !STOP.has(w)).map(stem);

/** Share of a's content words that also appear in b (0..1). 1 when a has no content words. */
export function tokenOverlap(a, b) {
  const ta = ruleTokens(a);
  if (!ta.length) return 1;
  const tb = new Set(ruleTokens(b));
  return ta.filter((w) => tb.has(w)).length / ta.length;
}

/** True if quote is (fuzzily) part of text: a normalised substring, or >= min of its content words appear there. */
export function fuzzyContains(text, quote, min = 0.6) {
  const q = norm(quote).replace(/^["'\s]+|["'.\s]+$/g, '');
  if (!q) return false;
  if (norm(text).includes(q)) return true;
  return ruleTokens(q).length >= 2 && tokenOverlap(q, text) >= min;
}

const docIdRe = (id) => new RegExp(`(?<![A-Za-z0-9-])${id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![0-9])`, 'i');

/**
 * Check one error's source and quote.
 *   source must name a real KB/SOP id of the case or track, and its rule text (the source minus the ids) must match
 *   that document's text (token overlap >= 0.6). quote must be part of the trainee reply (or, for asked_known_info,
 *   of the customer's earlier words). An unverifiable source or quote is dropped; the error type stays.
 * docs: [{id, title, body}] (KB articles and SOPs). customerText: what the customer wrote so far.
 */
export function verifyError(e, { docs, reply, customerText = '' }) {
  const src = String(e.source || '');
  const named = docs.filter((d) => d?.id && docIdRe(d.id).test(src));
  let rule = src;
  for (const d of named) rule = rule.replace(new RegExp(docIdRe(d.id).source, 'gi'), ' ');
  rule = rule.replace(/^[\s:/,;()\-\u2013\u2014|]+/, '').replace(/[\s:/,;|]+$/, '');
  const sourceOk = named.length > 0 && named.some((d) => tokenOverlap(rule, `${d.title || ''} ${d.body || ''}`) >= 0.6);
  const quoteTexts = e.type === 'asked_known_info' ? [reply, customerText] : [reply];
  const quoteOk = !!e.quote && quoteTexts.some((t) => fuzzyContains(t, e.quote));
  return { ...e, source: sourceOk ? src : '', quote: quoteOk ? e.quote : '', verified: sourceOk && quoteOk, sourceVerified: sourceOk, quoteVerified: quoteOk };
}

export function verifyErrors(errors, ctx) { return (errors || []).map((e) => verifyError(e, ctx)); }

/**
 * Grade one trainee reply.
 * pc: practice case {key, requestType, summary, resolution, kbUsed, customer:{opening}}, kb: all KB, sop: all SOPs
 * history: {turns, replies} BEFORE this reply. Returns {mark, errors, good, why}.
 */
export async function gradeReply(pc, kb, sop, history, reply, llm) {
  const prompt = GRADE({
    kb: kbText(pickKb(kb, pc.kbUsed, reply)), sop: sopText(sop), key: pc.key, requestType: pc.requestType, summary: pc.summary,
    thread: practiceThread(pc.customer.opening, history.turns, history.replies), resolution: pc.resolution, kbUsed: JSON.stringify(pc.kbUsed || []), reply,
  });
  let r;
  try { r = await llm.json(GRADE_SYS, prompt, GRADE_SCHEMA); } catch (e) { return { mark: 'none', errors: [], good: '', why: `Grading failed: ${e.message}`, failed: true }; }
  const customerText = [pc.customer.opening, ...(history.replies || [])].join('\n');
  const docs = [...(kb || []), ...(sop || [])];
  // [verbatim hook] rule text copied from the cited KB/SOP (model text kept in `reasoning`), then checked against the docs and the reply
  const errors = verifyErrors(verbatimSources(normalizeErrors(r.errors), docs), { docs, reply, customerText });
  return { mark: mark(errors), errors, good: r.good || '', why: r.why || '', verified: errors.every((e) => e.verified) };
}
