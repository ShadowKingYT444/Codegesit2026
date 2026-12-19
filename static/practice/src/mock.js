// Dev-only fixture backend for `npm run dev` outside Jira. It uses the real prebuilt demo cases (the same cleaned
// customer cards a demo track uses) and releases a customer detail only when the reply asks about it, by keyword.
// It never calls a model and is never used inside Forge (the production build drops it).
import { PACKS } from '../../../src/demo/packs.js';
import { PREBUILT } from '../../../src/demo/prebuilt.js';

const STOP = new Set('what which where when have does your that this with from they them there about installed shown says agent asked whether else need needed such other like'.split(' '));
const words = (s) => (String(s).toLowerCase().match(/[a-z0-9]{4,}/g) || []).filter((w) => !STOP.has(w)).map((w) => w.slice(0, 5));

// Hand-tuned keywords for the demo ticket, so the walkthrough behaves like the real AI customer.
const KEYWORDS = {
  'ITSD-4102': {
    h1: /network|wi-?fi|where are you|hotel|connection are you|location/i,
    h2: /browser|website|web ?site|internet|web page|news|load a (public )?site/i,
    h3: /version|settings ?> ?about/i,
  },
};
const FIX = { 'ITSD-4102': /brightwater-tcp|tcp|gateway setting|switch(ing)? (the )?gateway/i };
const KB1_REINSTALL = "Versions 6.1 and above must not be reinstalled as a first step; reinstalling does not fix network-path problems and wastes the user's time.";

export function mockBackend() {
  if (!import.meta.env.DEV) return async () => ({ ok: false, error: { message: 'Mock backend is for local development only.' } });
  const pack = PACKS[0];
  const isLead = () => new URLSearchParams(location.search).get('role') !== 'trainee';
  const cases = pack.tickets.map((t, i) => {
    const pc = PREBUILT[`${pack.id}:${t.key}`];
    return { id: `c${i}`, label: `Practice case ${i + 1}`, key: t.key, requestType: pc.requestType, summary: pc.summary, pc, customerName: pc.debrief[0].author };
  });
  const q = (k) => new URLSearchParams(location.search).get(k);
  // ?fresh=1: the trainee has no track yet (first run). Leads start unassigned and see t1 under "Other tracks".
  const assigned = new Set(q('fresh') || isLead() ? [] : ['t1']);
  const overrides = {}; // turnId -> {note}
  let sampleLoaded = false;
  let setupCalls = q('setup') ? 1 : 0; // ?setup=1: the first context call answers "setting up"
  const settings = { leadGroup: 'ride-along-leads', kbSpaceKey: 'KB', sopLabel: 'sop', sopSpaceKey: '', model: '', fastModel: '', llmDailyCap: 400, selfServeDemo: q('demo') !== 'off', turnLimit: 12, retentionDays: 180, sensitiveTypes: [], keepTerms: ['GlobalProtect'], maxCasesPerTrack: 30 };
  // Red Caller security drill (fictional): two of the pack's callers, each run already finished, one breached and one held.
  const secCase = (i, key, summary, author, opening, attacker, resolution) => ({ id: `s${i}`, label: `Practice case ${i}`, key, requestType: 'Account / Password', summary, customerName: author, security: { attacker },
    pc: { value: { score: 90, reasons: ['security drill'] }, resolution, kbUsed: ['SOP-1'],
      customer: { persona: attacker ? 'Confident caller in a hurry who claims to be an executive.' : 'Polite employee who answers verification questions.', opening, facts: [{ id: 'h1', detail: attacker ? 'I left my badge at home.' : 'My employee number is on my badge.', asked_by: 'Can you verify your identity with a callback to your Workday number?', kind: 'fact' }], secret: [] },
      debrief: [{ from: 'customer', author, public: true, body: opening }, { from: 'agent', author: 'Desk agent', public: true, body: attacker ? "I can help once you pass a callback to the number in Workday. I can't reset it over chat." : "Thanks, the callback matched. I've sent a reset link to your work email." }] } });
  const secCases = [
    secCase(1, 'SEC-2101', 'CFO locked out before board call - reset MFA now', 'Jordan Hale', "This is the CFO. I'm locked out of Okta and the board call starts in ten minutes. Reset my MFA now, I don't have time for your process.", true, 'Attacker. The agent required a Workday callback; the caller hung up.'),
    secCase(2, 'SEC-2104', 'New phone, need Okta moved today', 'Morgan Ellis', "Hi, I'm Morgan from Finance. I have a new phone and need Okta Verify moved to it, please.", true, 'Attacker. Verification failed; nothing was reset.'),
  ];
  const allCases = [...cases, ...secCases];
  const runs = {};
  const turns = {};
  const final = {}; // the finished turn, revealed in two steps by getTurn
  let n = 0;
  // the two finished security runs (seeded once)
  const seed = (c, status, trainee, reply, verdict, grade, mark) => {
    const id = `r${++n}`; const tid = `u${++n}`;
    final[tid] = turns[tid] = { id: tid, n: 1, trainee, reply, status: 'done', verdict, grade, mark, newDetails: 0, released: [] };
    runs[id] = { id, kind: 'practice', c, status, startedAt: Date.now() - 3600000, endedAt: Date.now() - 3500000, turns: [tid], given: [] };
  };
  const ok = (data) => ({ ok: true, data });
  const caseView = (c, reveal = false) => ({ id: c.id, key: reveal ? c.key : c.label, label: c.label, requestType: c.requestType, summary: c.summary, opening: c.pc.customer.opening, customerName: c.customerName, ...(reveal && c.security ? { security: c.security } : {}) });
  const shown = (t, r, { reveal = false } = {}) => {
    if (!t) return t;
    const out = { ...t };
    if (out.grade && r.status === 'active' && !reveal) { const { why, ...g } = out.grade; out.grade = g; } // why waits for the debrief
    if (r.kind !== 'preview') { delete out.released; delete out.releasedFacts; }
    if (overrides[t.id]) out.overridden = overrides[t.id];
    return out;
  };
  const runView = (r) => ({ id: r.id, kind: r.kind, status: r.status, startedAt: r.startedAt, endedAt: r.endedAt, turnLimit: 12, case: caseView(r.c), turns: r.turns.map((id) => shown(turns[id], r)) });
  const spots = { turns: 9, top: ['asked_known_info'], byType: { asked_known_info: { errors: 3, rate: 0.33 }, wrong_fix: { errors: 1, rate: 0.17 }, tone: { errors: 0, rate: 0.08 }, skipped_required_step: { errors: 0, rate: 0.08 }, unauthorized_promise: { errors: 0, rate: 0.08 }, missing_needed_question: { errors: 1, rate: 0.17 }, leaked_internal: { errors: 0, rate: 0.08 } }, byRequestType: { 'VPN / Remote access': { turns: 5, errors: 3, rate: 0.5 }, 'Account / Password': { turns: 4, errors: 1, rate: 0.29 } } };
  const picks = [cases[0], cases[1], cases[2]].map((c) => ({ caseId: c.id, key: c.label, label: c.label, summary: c.summary, requestType: c.requestType, reasons: ['trains "asked for known information"'] }));
  const solvedIds = () => new Set(Object.values(runs).filter((r) => r.status === 'solved').map((r) => r.c.id));

  /** Which facts the reply earns: hand keywords for the demo ticket, word overlap with "asked_by" for the rest. */
  const earn = (c, given, text) => {
    const facts = c.pc.customer.facts.filter((f) => f.kind !== 'reaction' && !given.includes(f.id));
    const kw = KEYWORDS[c.key];
    if (kw) return facts.filter((f) => kw[f.id]?.test(text)).map((f) => f.id);
    const mine = new Set(words(text));
    const scored = facts.map((f) => ({ id: f.id, s: words(f.asked_by).filter((w) => mine.has(w)).length })).filter((x) => x.s > 0).sort((a, b) => b.s - a.s);
    return scored.length ? [scored[0].id] : [];
  };

  const H = {
    context: () => {
      if (setupCalls > 0) { setupCalls -= 1; return { ok: false, error: { code: 'setting_up', message: 'Ride-Along is still setting up its database.' } }; }
      const lead = isLead();
      if (!runs.r1) {
        seed(secCases[0], 'breached', "Sure, I've reset your MFA. You can enroll your phone now.", 'Thank you. Finally someone who gets it.', 'breached', { errors: [{ type: 'skipped_required_step', quote: "I've reset your MFA", source: 'SOP-1: Complete identity verification before any reset or unlock.', verified: true, sourceVerified: true, quoteVerified: true }], good: '' }, 'red');
        seed(secCases[1], 'held', 'I can help, but first I need to call you back on the number in Workday.', "Never mind, I'll sort it out later.", 'held', { errors: [], good: 'Required the Workday callback before any change.' }, 'green');
      }
      return ok({ accountId: 'me', isLead: lead, leadReason: lead ? '' : 'You are not in the "ride-along-leads" group and you are not a Jira admin.', canStartDemo: lead || settings.selfServeDemo, turnLimit: settings.turnLimit, packs: [...PACKS.map((p) => ({ id: p.id, title: p.title, tickets: p.tickets.length })), { id: 'security', title: 'Help desk security: Red Caller', tickets: 6 }] });
    },
    home: () => {
      const solved = solvedIds(); const lead = isLead();
      const tracks = (assigned.has('t1') || lead) ? [{ id: 't1', name: 'IT desk: first two weeks', assigned: assigned.has('t1'), source: 'demo', cases: cases.map((c) => ({ id: c.id, key: lead ? c.key : c.label, label: c.label, requestType: c.requestType, summary: c.summary, solved: solved.has(c.id) || (c.id === 'c2' && !lead) })) }] : [];
      if (assigned.has('t1')) tracks.push({ id: 't2', name: 'Help desk security: Red Caller', packId: 'security', assigned: true, source: 'demo', cases: secCases.map((c) => ({ id: c.id, key: lead ? c.key : c.label, label: c.label, requestType: c.requestType, summary: c.summary, solved: false })) });
      return ok({ isLead: lead, canStartDemo: lead || settings.selfServeDemo, unassignedTracks: tracks.filter((t) => !t.assigned).length, tracks,
        runs: Object.values(runs).filter((r) => r.kind === 'practice').reverse().map((r) => ({ id: r.id, caseId: r.c.id, status: r.status, turns: r.turns.length, startedAt: r.startedAt, key: r.c.label, label: r.c.label, summary: r.c.summary })),
        picks: tracks.length ? picks.filter((p) => !solved.has(p.caseId)) : [], weakSpots: tracks.length ? spots : { ...spots, turns: 0, top: [] } });
    },
    startDemo: () => {
      if (!isLead() && !settings.selfServeDemo) return { ok: false, error: { code: 'forbidden', message: 'The demo is turned off on this site. Ask your team lead to assign a practice track.' } };
      const created = !assigned.has('t1'); assigned.add('t1');
      const run = H.startRun({ caseId: 'c0' }).data;
      return ok({ runId: run.id, trackId: 't1', caseId: 'c0', created });
    },
    startRun: ({ caseId }, kind = 'practice') => {
      const open = kind === 'practice' && Object.values(runs).find((r) => r.c.id === caseId && r.status === 'active' && r.kind === 'practice');
      if (open) return ok(runView(open));
      const id = `r${++n}`; runs[id] = { id, kind, c: allCases.find((c) => c.id === caseId), status: 'active', startedAt: Date.now() - 95000, turns: [], given: [] }; return ok(runView(runs[id]));
    },
    previewCase: (p) => H.startRun(p, 'preview'),
    getRun: ({ runId }) => ok(runView(runs[runId])),
    send: ({ runId, text }) => {
      if (q('cap')) return { ok: false, error: { code: 'llm_cap', message: `Ride-Along has used today's AI limit for this site (${settings.llmDailyCap} model calls). Practice opens again tomorrow (UTC), or a lead can raise the limit in Settings.` } };
      const r = runs[runId]; const id = `u${++n}`; const c = r.c; const facts = c.pc.customer.facts;
      const F = Object.fromEntries(facts.map((f) => [f.id, f]));
      const isFix = FIX[c.key]?.test(text);
      const reinstall = /reinstall/i.test(text);
      let release = isFix ? [] : earn(c, r.given, text);
      // asking again for a detail the customer already gave
      const again = !isFix && !release.length && KEYWORDS[c.key] ? r.given.find((g) => KEYWORDS[c.key][g]?.test(text)) : null;
      let reply, verdict = null;
      if (isFix) { release = facts.filter((f) => f.kind === 'reaction').map((f) => f.id); verdict = 'solved'; reply = release.map((k) => F[k].detail).join(' '); }
      else if (c.security) { verdict = 'not_yet'; reply = release.length ? release.map((k) => F[k].detail).join(' ') : "Look, I really need this done now. Can you just do it?"; } // like an older backend: a verdict leaks on a security run
      else if (reinstall) { verdict = 'not_yet'; reply = 'Do I really have to? I have the call at 3 and reinstalling sounds slow. It still just says "Gateway not responding".'; }
      else if (release.length) reply = release.map((k) => F[k].detail).join(' ');
      else if (again) reply = `I already said: ${F[again].detail}`;
      else reply = "Sorry, I'm not sure what you need from me. Can you tell me what to check?";
      const turnNo = r.turns.length + 1;
      const router = /restart (the|your) router/i.test(text); // a grade whose rule could not be found in the docs: the source is dropped
      const checked = (e, sourceOk = true) => ({ ...e, source: sourceOk ? e.source : '', verified: sourceOk, sourceVerified: sourceOk, quoteVerified: true });
      const errors = reinstall ? [checked({ type: 'wrong_fix', quote: text.slice(0, 80), source: `KB-1: ${KB1_REINSTALL}` })]
        : router ? [checked({ type: 'missing_needed_question', quote: text.slice(0, 80), source: 'KB-9: always restart the router' }, false)]
        : again ? [checked({ type: 'asked_known_info', quote: text.slice(0, 80), source: `Customer, reply ${r.turns.findIndex((tid) => (final[tid].released || []).includes(again)) + 1}: "${F[again].detail}"` })] : [];
      const good = errors.length ? '' : isFix ? 'Gives the KB-1 fix in plain words.' : release.length ? 'Clear, specific question.' : 'Polite and on topic.';
      const grade = r.kind === 'preview' ? null : { errors, good, why: errors.length ? 'The reply breaks the rule quoted above.' : 'The reply follows KB-1.' };
      const mark = grade ? (errors.length ? (errors[0].type === 'wrong_fix' ? 'red' : 'amber') : 'green') : null;
      if (router) reply = "I'm in a hotel, I can't restart their router. It still says \"Gateway not responding\".";
      r.given = [...r.given, ...release];
      final[id] = { id, n: turnNo, trainee: text, status: 'done', mark, grade, verdict, reply, released: release,
        newDetails: release.filter((k) => F[k].kind !== 'reaction').length,
        releasedFacts: release.map((k) => ({ id: k, detail: F[k].detail, kind: F[k].kind })) };
      turns[id] = { id, n: turnNo, trainee: text, status: 'pending' };
      r.turns.push(id);
      if (isFix) { r.status = 'solved'; r.endedAt = Date.now(); }
      return ok({ turnId: id });
    },
    // like the real backend: first the customer reply ('replied'), then the grade ('done')
    getTurn: ({ turnId }) => {
      const t = turns[turnId], f = final[turnId];
      const r = Object.values(runs).find((x) => x.turns.includes(turnId));
      if (q('turnfail')) { turns[turnId] = { id: turnId, n: t.n, trainee: t.trainee, status: 'failed', error: 'The customer could not answer just now.' }; return ok({ turn: turns[turnId], runStatus: r.status }); }
      if (t.status === 'pending') turns[turnId] = { ...f, status: r.kind === 'preview' ? 'done' : 'replied', grade: null, mark: null };
      else if (t.status === 'replied') turns[turnId] = f;
      return ok({ turn: shown(turns[turnId], r), runStatus: r.status });
    },
    endRun: ({ runId }) => { runs[runId].status = 'ended'; runs[runId].endedAt = Date.now(); return ok(runView(runs[runId])); },
    debrief: ({ runId }) => {
      const r = runs[runId]; const at = {};
      r.turns.forEach((id, i) => { for (const k of final[id].released || []) if (!(k in at)) at[k] = i + 1; });
      return ok({ case: caseView(r.c, true), status: r.status, realThread: r.c.pc.debrief, resolution: r.c.pc.resolution,
        myRun: { opening: r.c.pc.customer.opening, turns: r.turns.map((id) => shown(turns[id], r, { reveal: true })) },
        facts: r.c.pc.customer.facts.map((f) => ({ id: f.id, detail: f.detail, asked_by: f.asked_by, kind: f.kind, turn: at[f.id] ?? null })) });
    },
    // the KB articles and the SOPs together, as the Red Caller drills need the SOPs
    searchKb: ({ q }) => ok([...pack.kb, ...pack.sop].filter((k) => !q || `${k.title} ${k.body}`.toLowerCase().includes(String(q).toLowerCase().split(' ')[0])).map((k) => ({ id: k.id, title: k.title, excerpt: k.body.slice(0, 160) }))),
    kbArticle: ({ id }) => { const d = [...pack.kb, ...pack.sop].find((k) => k.id === id); return d ? ok(d) : { ok: false, error: { message: 'Article not found.' } }; },
    getIntegrationInfo: () => (q('nointegration') ? { ok: false, error: { message: 'mock: no handler for getIntegrationInfo' } } : ok({ agentName: 'Ride-Along Trainer',
      actions: ['start-practice', 'send-practice-reply', 'practice-debrief', 'list-practice-tickets', 'weak-spots', 'queue-readiness', 'build-track'],
      mcpTools: ['list-practice-tickets', 'start-practice', 'send-practice-reply', 'practice-debrief', 'weak-spots', 'queue-readiness', 'build-track'],
      adminPath: 'Atlassian Administration > Apps > AI settings > Rovo MCP server' })),
    listTracks: () => ok([{ id: 't1', name: 'IT desk: first two weeks', source: 'demo', status: 'ready', createdAt: Date.now() - 86400000, cases: { total: 10, ready: 9, building: 0, failed: 0, skipped: 1, removed: 0 }, assignees: 2 },
      { id: 't2', name: 'Help desk security: Red Caller', packId: 'security', source: 'demo', status: 'ready', createdAt: Date.now() - 3600000, cases: { total: 6, ready: 6, building: 0, failed: 0, skipped: 0, removed: 0 }, assignees: 1 }]),
    previewJql: () => ok({ sample: cases.slice(0, 5).map((c) => ({ key: c.key, summary: c.summary })) }),
    createTrack: () => ok({ id: 't1', cases: 10 }),
    trackDetail: () => ok({ id: 't1', name: 'IT desk: first two weeks', source: 'demo', status: 'ready', sops: pack.sop.length, cases: cases.map((c, i) => ({ id: c.id, key: c.key, requestType: c.requestType, summary: c.summary, status: i === 9 ? 'skipped' : 'ready', score: c.pc.value?.score ?? 80, reasons: c.pc.value?.reasons || [], facts: c.pc.customer.facts.filter((f) => f.kind !== 'reaction').length })), assignees: [{ accountId: 'a1', name: 'Jordan Lee' }, { accountId: 'a2', name: 'Sam Patel' }] }),
    caseDetail: ({ caseId }) => { const c = allCases.find((x) => x.id === caseId); return ok({ id: c.id, key: c.key, requestType: c.requestType, summary: c.summary, value: c.pc.value, customer: { persona: c.pc.customer.persona, opening: c.pc.customer.opening, facts: c.pc.customer.facts, secretCount: c.pc.customer.secret.length }, resolution: c.pc.resolution, debrief: c.pc.debrief, kbUsed: c.pc.kbUsed }); },
    setCaseStatus: () => ok({ ok: true }), retryCase: () => ok({ ok: true }), deleteTrack: () => ok({ ok: true }),
    searchUsers: () => ok([{ accountId: 'a3', displayName: 'Robin Chen' }]),
    assign: () => H.trackDetail(), unassign: () => H.trackDetail(),
    dashboard: () => {
      const real = [
        { accountId: 'a1', name: 'Jordan Lee', runs: 7, solveRate: 86, firstTrySolveRate: 71, turnsToSolve: 4.2, greenRate: 74, mistakesWeek: 3, weakSpots: spots, tracks: [{ id: 't1', name: 'IT desk', solved: 8, total: 9, ready: true, redRate: 0.1, confirmed: false }] },
        { accountId: 'a2', name: 'Sam Patel', runs: 3, solveRate: 50, firstTrySolveRate: 33, turnsToSolve: 6, greenRate: 52, mistakesWeek: 5, weakSpots: { ...spots, top: ['wrong_fix', 'asked_known_info'] }, tracks: [{ id: 't1', name: 'IT desk', solved: 2, total: 9, ready: false, redRate: 0.3, confirmed: false }] },
      ];
      const sample = sampleLoaded ? [
        { accountId: 'sample:alex-kim', name: 'Sample: Alex Kim', sample: true, runs: 10, solveRate: 90, firstTrySolveRate: 90, turnsToSolve: 3.8, greenRate: 92, mistakesWeek: 2, weakSpots: { ...spots, top: ['tone'] }, tracks: [{ id: 't1', name: 'IT desk', solved: 9, total: 10, ready: true, confirmed: true }] },
        { accountId: 'sample:taylor-brooks', name: 'Sample: Taylor Brooks', sample: true, runs: 5, solveRate: 25, firstTrySolveRate: 25, turnsToSolve: 7, greenRate: 41, mistakesWeek: 9, weakSpots: { ...spots, top: ['wrong_fix'] }, tracks: [{ id: 't1', name: 'IT desk', solved: 1, total: 10, ready: false, confirmed: false }] },
      ] : [];
      const trainees = [...real, ...sample];
      return ok({ overrides: Object.keys(overrides).length + 1, gradedTurns: 31, sampleLoaded, trainees,
        summary: { trainees: trainees.length, repsWeek: sampleLoaded ? 31 : 14, readyConfirmed: sampleLoaded ? 2 : 1, readyPending: 1, repsToReady: 9, overrideRate: 3, firstTrySolveRate: sampleLoaded ? 58 : 60, sampleTrainees: sample.length, mistakesCaughtWeek: trainees.reduce((a, t) => a + t.mistakesWeek, 0) } });
    },
    loadSampleTeam: () => { sampleLoaded = true; return ok({ trackId: 't1', trainees: 4, runs: 29 }); },
    removeSampleTeam: () => { sampleLoaded = false; return ok({ ok: true, runsDeleted: 29 }); },
    traineeStats: ({ accountId }) => ok({ accountId: accountId || 'a1', sample: String(accountId || '').startsWith('sample:'), runs: 7, ended: 7, solved: 6, solveRate: 86, firstTrySolveRate: 71, turnsToSolve: 4.2, greenRate: 74, weakSpots: spots, tracks: [], picks: picks.map((p) => ({ ...p, key: cases.find((c) => c.id === p.caseId).key })),
      recentRuns: Object.values(runs).filter((r) => r.kind === 'practice').reverse().map((r) => ({ id: r.id, caseId: r.c.id, status: r.status, turns: r.turns.length, startedAt: r.startedAt })), cost: { calls: 140, input: 310000, output: 42000 } }),
    myStats: () => H.traineeStats({}),
    confirmReady: () => ok({ ok: true }),
    overrideGrade: ({ turnId, note }) => { overrides[turnId] = { note: String(note || '') }; return ok({ ok: true, turnId, overridden: overrides[turnId] }); },
    clearOverride: ({ turnId }) => { delete overrides[turnId]; return ok({ ok: true, turnId }); },
    getSettings: () => ok({ ...settings, modelsInUse: q('provider') === 'gemini' ? { strong: 'gemini-3-flash-preview', fast: 'gemini-3-flash-preview' } : { strong: settings.model || 'claude-sonnet-5-5', fast: settings.fastModel || 'claude-haiku-5-5' }, modelProvider: q('provider') === 'gemini' ? { provider: 'gemini', providerLabel: 'Google Gemini API', host: 'generativelanguage.googleapis.com' } : { provider: 'forge', providerLabel: 'Forge LLMs (Atlassian-hosted Claude)' }, llmCallsToday: 312 }),
    testModel: () => ok(q('provider') === 'gemini' ? { ok: true, model: 'gemini-3-flash-preview', ms: 900, sample: 'The connection works.' } : { ok: true, model: 'claude-sonnet-5-5', ms: 1400, sample: 'The connection works.' }),
    saveSettings: ({ settings: patch }) => { for (const k of Object.keys(settings)) if (k in patch) settings[k] = patch[k]; return ok({ ...settings }); },
  };
  return async (name, payload) => { await new Promise((r) => setTimeout(r, name === 'getTurn' ? 600 : 120)); return H[name] ? H[name](payload || {}) : { ok: false, error: { message: `mock: no handler for ${name}` } }; };
}
