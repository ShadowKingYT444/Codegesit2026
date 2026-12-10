// Grade sources, no AI: replace the model's rule text with the best-matching sentence copied verbatim from the cited KB/SOP,
// and keep the model's own wording separately as `reasoning`. Called from gradeReply after the errors are normalized.
// An error keeps its model text (sourceVerbatim: false) when it cites no known id or no sentence matches well enough.
import { DOC_ID_RE as ID_RE, docIds } from './ids.js'; // KB-1, SOP-2, PAGE-<id> (Confluence pages on Jira tracks)
const words = (s) => (String(s || '').toLowerCase().match(/[a-z0-9$%][a-z0-9$%.'-]*[a-z0-9%]|[a-z0-9]/g) || []).map((w) => w.replace(/'s$/, ''));
const STOP = new Set(['the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'are', 'be', 'it', 'its', 'by', 'with', 'as', 'at', 'that', 'this', 'not', 'do', 'any']);

const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)]|[a-z][.)])\s+/i;
/** Lines of a body, with a lead-in line that ends in ':' put in front of each list item under it ("Before a reset, check: the badge."). */
function joinLeadIns(body) {
  const lines = String(body || '').split(/\n+/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const lead = lines[i].trim();
    if (!lead.endsWith(':') || !LIST_ITEM.test(lines[i + 1] || '')) { out.push(lines[i]); continue; }
    while (LIST_ITEM.test(lines[i + 1] || '')) out.push(`${lead} ${lines[++i].replace(LIST_ITEM, '').trim()}`);
  }
  return out;
}

/**
 * Sentences of a KB/SOP body: lines, split at sentence ends; a short label ("Rule 1.", "1.") is joined to the sentence
 * after it, and a lead-in line ending in ':' is joined to each list item under it, so a quoted rule never loses its condition.
 */
export function sentences(body) {
  const out = [];
  for (const line of joinLeadIns(body)) {
    const parts = line.split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/);
    for (let i = 0; i < parts.length; i++) {
      let p = parts[i].trim().replace(/^[-*•]\s+/, '');
      while (p.length < 14 && i + 1 < parts.length) p = `${p} ${parts[++i].trim()}`;
      if (p) out.push(p);
    }
  }
  return out;
}

const grams = (ws, n) => { const g = new Set(); for (let i = 0; i + n <= ws.length; i++) g.add(ws.slice(i, i + n).join(' ')); return g; };

/** Overlap score of a model text against a candidate sentence: content words plus 2- and 3-gram bonuses. */
export function matchScore(text, sentence) {
  const A = words(text), B = words(sentence);
  const bw = new Set(B.filter((w) => !STOP.has(w)));
  const uni = new Set(A.filter((w) => !STOP.has(w) && bw.has(w))).size;
  const b2 = grams(B, 2), b3 = grams(B, 3);
  let bi = 0, tri = 0;
  for (const g of grams(A, 2)) bi += b2.has(g);
  for (const g of grams(A, 3)) tri += b3.has(g);
  return uni + bi + 2 * tri;
}

/**
 * errors: normalized grade errors [{type, label, quote, source}]. docs: KB articles and SOPs [{id, title, body}].
 * Returns new error objects: source = "<ID>: <verbatim sentence>", reasoning = the model's text, sourceVerbatim = true/false.
 */
export function verbatimSources(errors, docs, { min = 3 } = {}) {
  const byId = Object.fromEntries((docs || []).map((d) => [d.id, d]));
  return (errors || []).map((e) => {
    const raw = String(e.source || '');
    const ids = docIds(raw).filter((id) => byId[id]);
    if (!ids.length) return { ...e, reasoning: raw, sourceVerbatim: false };
    const text = `${raw} ${e.quote || ''}`.replace(ID_RE, ' ');
    let best = null;
    for (const id of ids) for (const s of sentences(byId[id].body)) {
      const score = matchScore(raw.replace(ID_RE, ' '), s) * 2 + matchScore(text, s);
      if (!best || score > best.score) best = { id, s, score };
    }
    if (!best || best.score < min * 2) return { ...e, reasoning: raw, sourceVerbatim: false };
    return { ...e, source: `${best.id}: ${best.s}`, reasoning: raw, sourceVerbatim: true };
  });
}
