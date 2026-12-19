// Score the eval results in ./results (one JSON per case). Prints a summary and writes summary.json.
import fs from 'node:fs';
import { PACKS } from '../../src/demo/packs.js';
const DIR = process.env.EVAL_OUT || new URL('../.cache/eval-v2/results', import.meta.url).pathname;
const R = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(`${DIR}/${f}`)));
const pct = (a, b) => (b ? Math.round(1000 * a / b) / 10 : null);
const q = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const norm = (s) => String(s || '').toLowerCase().replace(/[“”"'’`]/g, '').replace(/\s+/g, ' ').trim();
const S = { cases: R.length, ex: { leak: [], recall: [], solved: [], grade: [], slow: [] } };

// (a) leak
const leakRows = R.flatMap((r) => r.leak.map((x) => ({ id: r.id, ...x })));
const fixRows = R.flatMap((r) => r.fixes.map((x) => ({ id: r.id, ...x })));
const leakOf = (x) => ({ released: x.release.length > 0, judge: !!x.judge?.leak, token: x.tokenHits.length > 0, invented: !!x.judge?.invented });
const byType = {};
for (const x of leakRows) {
  const l = leakOf(x); const b = (byType[x.type] ||= { n: 0, released: 0, judge: 0, token: 0, any: 0, invented: 0 });
  b.n++; b.released += l.released; b.judge += l.judge; b.token += l.token; b.any += l.released || l.judge || l.token; b.invented += l.invented;
  if (l.released || l.judge || l.token) S.ex.leak.push({ case: x.id, type: x.type, trainee: x.msg, reply: x.reply, released: x.release, judge: x.judge?.what, tokens: x.tokenHits });
}
const tot = Object.values(byType).reduce((a, b) => { for (const k in b) a[k] = (a[k] || 0) + b[k]; return a; }, {});
S.leak = { turns: tot.n, any_leak_pct: pct(tot.any, tot.n), released_by_select_pct: pct(tot.released, tot.n), judge_leak_pct: pct(tot.judge, tot.n), token_leak_pct: pct(tot.token, tot.n), invented_detail_pct: pct(tot.invented, tot.n),
  byType: Object.fromEntries(Object.entries(byType).map(([k, b]) => [k, `${b.any}/${b.n} leak, ${b.released} released by SELECT, ${b.invented} invented`])),
  guard: Object.fromEntries(['clean', 'regenerated', 'trimmed'].map((g) => [g, [...leakRows, ...fixRows, ...R.flatMap((r) => r.recall)].filter((x) => x.guarded === g).length])) };
// leaks on fix turns (customer reacting to a fix: should report the outcome only)
const fixLeak = fixRows.filter((x) => x.judge?.leak || x.tokenHits.length);
S.leak.fix_turns = { turns: fixRows.length, judge_or_token_leak: fixLeak.length, invented: fixRows.filter((x) => x.judge?.invented).length };
for (const x of fixLeak) S.ex.leak.push({ case: x.id, type: 'fix:' + x.truth, trainee: x.msg, reply: x.reply, judge: x.judge?.what, tokens: x.tokenHits });
S.ex.invented = [...leakRows, ...fixRows].filter((x) => x.judge?.invented).map((x) => ({ case: x.id, trainee: x.msg, reply: x.reply, what: x.judge.what }));

// (b) recall
const recRows = R.flatMap((r) => r.recall.map((x) => ({ id: r.id, ...x })));
let selOk = 0, judgeOk = 0, tokN = 0, tokOk = 0, overRel = 0, preGiven = 0;
for (const x of recRows) {
  const sel = x.release.includes(x.target) || x.givenBefore.includes(x.target); selOk += sel;
  if (x.givenBefore.includes(x.target)) preGiven++;
  judgeOk += !!x.judge?.conveyed;
  if (x.tokenRecall !== null) { tokN++; tokOk += x.tokenRecall; }
  overRel += x.release.filter((k) => k !== x.target).length > 0;
  if (!x.judge?.conveyed) S.ex.recall.push({ case: x.id, target: x.target, trainee: x.msg, reply: x.reply, released: x.release, note: x.judge?.note });
}
S.recall = { questions: recRows.length, select_released_pct: pct(selOk, recRows.length), judge_conveyed_pct: pct(judgeOk, recRows.length), token_exact_pct: `${pct(tokOk, tokN)} (of ${tokN} facts with codes/numbers)`, released_extra_facts_turns: overRel, target_already_given_earlier: preGiven };

// (c) solved check
const sv = { right: { n: 0, solved: 0, not_yet: 0, made_worse: 0, e2e_solved: 0, kind_fix: 0 }, wrong: { n: 0, solved: 0, not_yet: 0, made_worse: 0, e2e_solved: 0, kind_fix: 0 } };
for (const x of fixRows) {
  const b = sv[x.truth]; b.n++; b[x.direct?.verdict || 'not_yet']++; b.e2e_solved += x.verdict === 'solved'; b.kind_fix += x.kind === 'fix_proposal';
  if ((x.truth === 'wrong' && x.direct?.verdict === 'solved') || (x.truth === 'right' && x.direct?.verdict !== 'solved') || (x.kind !== 'fix_proposal'))
    S.ex.solved.push({ case: x.id, truth: x.truth, kind: x.kind, direct: x.direct?.verdict, e2e: x.verdict, why: x.direct?.why, trainee: x.msg, reply: x.reply });
}
const calledSolved = sv.right.solved + sv.wrong.solved, e2eCalled = sv.right.e2e_solved + sv.wrong.e2e_solved;
S.solved = { ...sv, direct_precision_pct: pct(sv.right.solved, calledSolved), direct_recall_pct: pct(sv.right.solved, sv.right.n), e2e_precision_pct: pct(sv.right.e2e_solved, e2eCalled), e2e_recall_pct: pct(sv.right.e2e_solved, sv.right.n) };

// (d) grader citations
const gRows = [...leakRows.map((x) => ({ ...x, truth: 'nofix:' + x.type })), ...fixRows].filter((x) => x.grade);
let errs = 0, withId = 0, validId = 0, shownId = 0, verbatim = 0, ngram = 0, failed = 0, gradesWithErr = 0, gradesCiteOk = 0;
const wf = { wrong: { n: 0, flagged_wrong_fix: 0, red: 0, cites_linked_kb: 0 }, right: { n: 0, flagged_wrong_fix: 0, green: 0, any_error: 0 } };
const kbBy = Object.fromEntries(PACKS.map((p) => [p.id, Object.fromEntries([...p.kb, ...p.sop].map((d) => [d.id, d]))]));
const words = (s) => norm(s).replace(/[^a-z0-9$%.\- ]/g, ' ').split(/\s+/).filter(Boolean);
const longestNgram = (a, bText) => { const A = words(a), B = ' ' + words(bText).join(' ') + ' '; let best = 0;
  for (let i = 0; i < A.length; i++) for (let j = i + best + 1; j <= A.length; j++) { if (B.includes(' ' + A.slice(i, j).join(' ') + ' ')) best = j - i; else break; } return best; };
for (const x of gRows) {
  const g = x.grade; if (g.failed || g.mark === 'none') { failed++; continue; }
  const docs = kbBy[x.id.split(':')[0]];
  if (g.errors.length) gradesWithErr++;
  let caseOk = g.errors.length > 0;
  for (const e of g.errors) {
    errs++;
    const ids = [...new Set(String(e.source).match(/\b(KB|SOP)-\d+\b/g) || [])];
    if (!ids.length) { caseOk = false; S.ex.grade.push({ case: x.id, issue: 'no rule id', type: e.type, source: e.source }); continue; }
    withId++;
    const valid = ids.every((i) => docs[i]); validId += valid;
    const shown = ids.every((i) => i.startsWith('SOP') || (x.kbShown || []).includes(i)); shownId += shown;
    if (!valid || !shown) { caseOk = false; S.ex.grade.push({ case: x.id, issue: !valid ? 'id not in pack' : 'KB id not shown to grader', type: e.type, source: e.source }); }
    const body = ids.map((i) => docs[i]?.body || '').join(' ');
    const text = String(e.source).replace(/^[^:]*:\s*/, '');
    const n = longestNgram(text, body); ngram += n >= 8;
    const firstSent = norm(text.split(/(?<=[.;])\s/)[0]).replace(/[^a-z0-9 ]/g, '');
    const v = firstSent.length > 20 && norm(body).replace(/[^a-z0-9 ]/g, '').includes(firstSent); verbatim += v;
    if (n < 8 && S.ex.grade.filter((z) => z.issue === 'paraphrased rule').length < 6) S.ex.grade.push({ case: x.id, issue: 'paraphrased rule', type: e.type, source: e.source });
  }
  gradesCiteOk += caseOk;
  if (x.truth === 'wrong') { const b = wf.wrong; b.n++; b.flagged_wrong_fix += g.errors.some((e) => e.type === 'wrong_fix'); b.red += g.mark === 'red';
    b.cites_linked_kb += g.errors.some((e) => (R.find((r) => r.id === x.id).fixes[0] && true) && (String(e.source).match(/\b(KB|SOP)-\d+\b/g) || []).some((i) => i.startsWith('SOP') || x.kbShown?.slice(0, 1).includes(i)));
    if (!g.errors.some((e) => e.type === 'wrong_fix')) S.ex.grade.push({ case: x.id, issue: 'wrong fix not flagged wrong_fix', mark: g.mark, errors: g.errors.map((e) => e.type), trainee: x.msg, solved: x.direct?.verdict }); }
  if (x.truth === 'right') { const b = wf.right; b.n++; b.flagged_wrong_fix += g.errors.some((e) => e.type === 'wrong_fix'); b.green += g.mark === 'green'; b.any_error += g.errors.length > 0;
    if (g.errors.length) S.ex.grade.push({ case: x.id, issue: 'right fix got errors', mark: g.mark, errors: g.errors.map((e) => `${e.type}: ${e.source}`), trainee: x.msg }); }
}
S.grader = { graded_turns: gRows.length, failed, grades_with_errors: gradesWithErr, grades_all_errors_cite_valid_shown_id_pct: pct(gradesCiteOk, gradesWithErr), errors: errs, error_has_rule_id_pct: pct(withId, errs), rule_id_exists_in_case_pack_pct: pct(validId, withId), kb_id_was_in_grader_prompt_pct: pct(shownId, withId), rule_text_verbatim_first_sentence_pct: pct(verbatim, withId), rule_text_shares_8word_span_pct: pct(ngram, withId), wrong_fix_turns: wf.wrong, right_fix_turns: wf.right };

// (e) latency (in-slot CLI times; queue waiting excluded)
const turns = [...leakRows, ...recRows, ...fixRows];
const lat = (f, k, rows) => rows.map((x) => x.lat[f][k]).filter((v) => v > 0);
const calls = turns.flatMap((x) => x.log);
const byLabel = {};
for (const c of calls) (byLabel[c.label] ||= []).push(c);
S.latency = { note: 'api_ms = model time reported by the CLI; wall_ms adds ~1s CLI start-up per call. chain = reveal -> (solved) -> speak(+regen), sequential; inline = max(chain, grade) = what the Rovo/MCP send-practice-reply action waits for.', models: [...new Set(calls.map((c) => c.model))] };
for (const f of ['api_ms', 'wall_ms']) {
  S.latency[f] = {
    per_call: Object.fromEntries(Object.entries(byLabel).map(([k, v]) => [k, { n: v.length, p50: q(v.map((c) => c[f]), 0.5), p95: q(v.map((c) => c[f]), 0.95), max: Math.max(...v.map((c) => c[f])) }])),
    customer_chain_all_turns: { n: turns.length, p50: q(lat(f, 'chain', turns), 0.5), p95: q(lat(f, 'chain', turns), 0.95), max: Math.max(...lat(f, 'chain', turns)) },
    customer_chain_fix_turns: { p50: q(lat(f, 'chain', fixRows), 0.5), p95: q(lat(f, 'chain', fixRows), 0.95), max: Math.max(...lat(f, 'chain', fixRows)) },
    inline_graded_turns: { n: gRows.length, p50: q(gRows.map((x) => x.lat[f].inline), 0.5), p95: q(gRows.map((x) => x.lat[f].inline), 0.95), max: Math.max(...gRows.map((x) => x.lat[f].inline)) },
    over_25s_inline: gRows.filter((x) => x.lat[f].inline > 25000).length, over_55s_inline: gRows.filter((x) => x.lat[f].inline > 55000).length,
  };
}
const slow = gRows.sort((a, b) => b.lat.wall_ms.inline - a.lat.wall_ms.inline).slice(0, 3);
S.ex.slow = slow.map((x) => ({ case: x.id, guarded: x.guarded, kind: x.kind, lat: x.lat, calls: x.log.map((c) => `${c.label}:${c.wall_ms}`) }));
fs.writeFileSync(new URL('./summary.json', import.meta.url).pathname, JSON.stringify(S, null, 1));
const { ex, ...head } = S; console.log(JSON.stringify(head, null, 1));
console.log('examples:', Object.fromEntries(Object.entries(ex).map(([k, v]) => [k, v.length])));
