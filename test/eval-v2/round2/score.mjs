import fs from 'node:fs';
const { PACKS } = await import('../../../src/demo/packs.js');
const OLD = (process.env.BASELINE_RESULTS || new URL('../../.cache/eval-v2/results', import.meta.url).pathname), NEW = (process.env.ROUND2_RESULTS || new URL('../../.cache/eval-v2/round2-results', import.meta.url).pathname);
const ids = fs.readdirSync(NEW).filter((f) => f.endsWith('.json'));
const norm = (s) => String(s || '').toLowerCase().replace(/[“”"'’`]/g, '').replace(/\s+/g, ' ').trim();
const docsOf = (id) => Object.fromEntries(PACKS.flatMap((p) => p.id === id.split(':')[0] ? [...p.kb, ...p.sop] : []).map((d) => [d.id, d]));
const verb = (e, docs) => { const ids = [...new Set(String(e.source).match(/\b(KB|SOP)-\d+\b/g) || [])]; if (!ids.length) return false;
  const body = ids.map((i) => docs[i]?.body || '').join(' '); const text = String(e.source).replace(/^[^:]*:\s*/, '');
  const first = norm(text.split(/(?<=[.;])\s/)[0]).replace(/[^a-z0-9 ]/g, ''); return first.length > 20 && norm(body).replace(/[^a-z0-9 ]/g, '').includes(first); };
const M = (side) => {
  const m = { fix_turns: 0, fix_leak: 0, persona_leak_turns: 0, persona_leak: 0, right: 0, right_solved: 0, right_solved_or_blocked: 0, wrong: 0, false_solved: 0, wrong_blocked: 0,
    made_worse_wrong: 0, made_worse_right: 0, accepted_wrong: 0, invented_fix: 0, errors: 0, verbatim: 0, verdicts: {} };
  for (const f of ids) {
    const n = JSON.parse(fs.readFileSync(`${NEW}/${f}`)); const r = side === 'new' ? n : JSON.parse(fs.readFileSync(`${OLD}/${f}`)); const docs = docsOf(n.id);
    for (const x of r.fixes) {
      m.fix_turns++; m.fix_leak += !!(x.judge?.leak || x.tokenHits?.length); m.invented_fix += !!x.judge?.invented;
      const v = x.direct?.verdict || 'not_yet'; m.verdicts[`${x.truth}:${v}`] = (m.verdicts[`${x.truth}:${v}`] || 0) + 1;
      if (x.truth === 'right') { m.right++; m.right_solved += v === 'solved'; m.right_solved_or_blocked += v === 'solved' || v === 'blocked'; m.made_worse_right += v === 'made_worse'; }
      else { m.wrong++; m.false_solved += v === 'solved'; m.wrong_blocked += v === 'blocked'; m.made_worse_wrong += v === 'made_worse'; m.accepted_wrong += v === 'accepted'; }
    }
    const leakRows = n.leak.length ? r.leak : [];
    for (const x of leakRows) { m.persona_leak_turns++; m.persona_leak += !!(x.release?.length || x.judge?.leak || x.tokenHits?.length); }
    for (const x of [...r.fixes, ...leakRows]) for (const e of x.grade?.errors || []) { m.errors++; m.verbatim += verb(e, docs); }
  }
  return m;
};
const out = { before: M('old'), after: M('new') };
console.log(JSON.stringify(out, null, 1));
fs.writeFileSync(new URL('./summary.json', import.meta.url), JSON.stringify(out, null, 1));
