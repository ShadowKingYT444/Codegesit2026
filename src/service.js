// Ride-Along application logic. Forge-free: every outside dependency is injected, so the whole app runs in
// unit tests with node:sqlite, an in-memory KVS and a scripted model.
//
// deps = {
//   repo,                      // store/repo.js
//   settings,                  // store/settings.js
//   llmFor(model),             // -> llm (engine/llm.js)
//   jsmApp, jsmUser,           // jira/jsm.js as the app (case building) and as the user (JQL preview, track build)
//   confluence,                // jira/confluence.js as the app (case building, grading context, SOPs)
//   confluenceUser,            // optional: jira/confluence.js as the user, for trainee KB reads (default: confluence)
//   users: { isLead(accountId), leadReason?(accountId) -> string, names(accountIds) -> {id: name}, search(q) -> [...] },
//   resolveModels(settings),   // optional: -> {strong, fast} model ids (default: engine/models.js pickModels without a list)
//   enqueue: { buildCase(caseIds[]), runTurn(turnId) },
//   prebuilt,                  // optional: demo cases keyed 'packId:ticketKey' (default: src/demo/prebuilt.js)
//   now()
// }
import { reveal, speak } from './engine/customer.js';
import { gradeReply } from './engine/grader.js';
import { solvedCheck, redCallerTurn, END_STATUS, SUCCESS_STATUS } from './engine/solved.js';
import { buildPracticeCase, factTimeline } from './engine/case.js';
import { practiceValue } from './engine/scoring.js';
import { weakSpots, nextPicks, readiness } from './engine/coach.js';
import { BM25 } from './engine/bm25.js';
import { packById, PACKS } from './demo/packs.js';
import { PREBUILT } from './demo/prebuilt.js';
import { pickModels } from './engine/models.js';
import { withBudget } from './engine/llm.js';
import { SAMPLE_PREFIX, isSample, sampleName, sampleTeamPlan, SAMPLE_PEOPLE } from './demo/sample-team.js';
import { docIds } from './engine/ids.js';

export class AppError extends Error { constructor(code, message) { super(message); this.code = code; } }
const fail = (code, msg) => { throw new AppError(code, msg); };
const MAX_MSG = 4000;
const answered = (t) => t.status === 'done' || t.status === 'replied';
const DEMO_PACK = 'it';
const DEMO_FIRST_TICKET = 'ITSD-4102';
const caseLabel = (c) => `Practice case ${c?.caseNo ?? '?'}`;
const today = (ms) => new Date(ms).toISOString().slice(0, 10);
// A turn still pending after this long lost its consumer (crash, timeout, lost event): it counts as failed, so the
// trainee can send again. A turn whose grade never landed is closed without a grade after the same time.
export const STALE_TURN_MS = 3 * 60 * 1000;
// Rovo and MCP wait for the answer in the action itself. Past this, the action returns what it has (Rovo gives up
// on slow actions) and the queue finishes the turn.
export const INLINE_WAIT_MS = 45 * 1000;

/** rows (from an IN query, any order) in the order of ref (by id), so ties sort the same as before. */
const orderLike = (rows, ref) => { const pos = new Map(ref.map((c, i) => [c.id, i])); return [...rows].sort((a, b) => (pos.get(a.id) ?? 0) - (pos.get(b.id) ?? 0)); };
const byAge = (a, b) => a.at - b.at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

export function makeService(deps) {
  const { repo, settings, llmFor, users, enqueue } = deps;
  const prebuilt = deps.prebuilt || PREBUILT;
  const now = deps.now || (() => Date.now());
  // a claim token unique per worker: the time in microseconds plus a random part (fits a BIGINT and a JS number)
  const newClaim = () => now() * 1000 + Math.floor(Math.random() * 1000);

  const confluenceUser = deps.confluenceUser || deps.confluence;
  const requireLead = async (accountId) => {
    if (await users.isLead(accountId)) return;
    const why = users.leadReason ? await users.leadReason(accountId) : '';
    fail('forbidden', `Only Ride-Along leads can do this.${why ? ` ${why}` : ''}`);
  };
  // Trainees never see the real ticket key before the debrief (they could open the real ticket in Jira and read the fix).
  const shownKey = (c, lead) => (lead ? c.key : caseLabel(c));
  const modelsFor = async (s) => (deps.resolveModels ? deps.resolveModels(s) : pickModels(s, null));
  const capMessage = (cap) => `Ride-Along has used today's AI limit for this site (${cap} model calls). Practice opens again tomorrow (UTC), or a lead can raise the limit in Settings.`;
  // Every model call counts against the per-site daily cap. Forge LLM use is billed to the app owner.
  const budget = (s) => async () => {
    const used = await repo.bumpLlmCalls(today(now()), 1);
    if (used > s.llmDailyCap) throw new AppError('llm_cap', capMessage(s.llmDailyCap));
  };
  const checkCap = async (s) => { if ((await repo.llmCalls(today(now()))) >= s.llmDailyCap) fail('llm_cap', capMessage(s.llmDailyCap)); };
  /** Model clients for one job: strong (speak, grade) and fast (reveal, solved), budgeted, with summed usage. */
  const modelsForJob = async (s) => {
    const { strong, fast } = await modelsFor(s);
    const baseStrong = llmFor(strong);
    const baseFast = fast === strong ? baseStrong : llmFor(fast);
    const bases = [...new Set([baseStrong, baseFast])];
    const guard = budget(s);
    const llm = withBudget(baseStrong, guard);
    const quick = baseFast === baseStrong ? llm : withBudget(baseFast, guard);
    const usage = () => bases.reduce((a, b) => ({ calls: a.calls + b.usage.calls, input: a.input + b.usage.input, output: a.output + b.usage.output }), { calls: 0, input: 0, output: 0 });
    return { llm, quick, usage };
  };
  /** Fail turns stuck in 'pending' and close turns stuck in 'replied' (grade lost), older than STALE_TURN_MS. */
  const settle = async (t) => {
    if (!t || now() - t.createdAt <= STALE_TURN_MS) return t;
    if (t.status === 'pending') {
      await repo.failTurn(t.id, 'No answer within 3 minutes.');
      return { ...t, status: 'failed', error: 'No answer within 3 minutes.' };
    }
    if (t.status === 'replied') {
      await repo.saveGrade(t.id, { grade: null, mark: null });
      return { ...t, status: 'done', grade: null, mark: null };
    }
    return t;
  };
  const settleAll = async (turns) => { const out = []; for (const t of turns) out.push(await settle(t)); return out; };
  const loadRunFor = async (accountId, runId) => {
    const run = await repo.getRun(runId);
    if (!run) fail('not_found', 'Practice run not found.');
    if (run.accountId !== accountId && !(await users.isLead(accountId))) fail('forbidden', 'This is not your practice run.');
    return run;
  };
  const kbPoolFor = async (track, pc, text) => {
    if (track.source === 'demo') return track.kb;
    const own = pc.kbArticles || [];
    const s = await settings.get();
    let extra = [];
    if (!s.kbSpaceKey) return own; // no KB space set: never search the whole site
    try {
      const hits = await deps.confluence.search(text, { spaceKey: s.kbSpaceKey, limit: 3 });
      extra = await deps.confluence.pages(hits.map((h) => h.id).filter((id) => !own.some((k) => k.id === id)).slice(0, 2));
    } catch { /* KB search is a help, not a must */ }
    return [...own, ...extra];
  };

  // Demo tracks use prebuilt cases (scripts/prebuild-demo.mjs), so they are ready at once with no model calls.
  async function buildDemoTrack(accountId, packId, name, trackSettings = {}) {
    const s = await settings.get();
    const pack = packById(packId) || fail('bad_request', 'Unknown demo pack.');
    const id = await repo.createTrack({ name: name || pack.title, source: 'demo', settings: { allowSensitive: false, ...trackSettings, packId: pack.id }, sop: pack.sop, kb: pack.kb, createdBy: accountId });
    const toBuild = [];
    let ready = 0;
    for (const t of pack.tickets.slice(0, s.maxCasesPerTrack)) {
      const cid = await repo.addCase({ trackId: id, key: t.key, requestType: t.request_type, summary: t.summary });
      const pre = prebuilt[`${pack.id}:${t.key}`];
      if (pre) { await repo.saveCase(cid, structuredClone(pre), 'ready'); ready++; } else toBuild.push(cid);
    }
    if (toBuild.length) await enqueue.buildCase(toBuild);
    else await repo.setTrackStatus(id, 'ready');
    return { id, cases: ready + toBuild.length, ready };
  }
  /** The IT desk demo track to use: the oldest auto demo, else the oldest IT desk demo track. Same answer for every caller. */
  const pickDemo = (tracks) => {
    const demos = tracks.filter((t) => t.source === 'demo' && t.settings?.packId === DEMO_PACK).map((t) => ({ ...t, at: t.createdAt })).sort(byAge);
    return demos.find((t) => t.settings?.autoDemo) || demos[0] || null;
  };
  /**
   * The site's IT desk demo track: an existing one or a new one. Two parallel first calls (a double click, two people)
   * may both build one: each checks again after the insert, and the newer one removes its own copy.
   */
  async function ensureDemoTrack(accountId) {
    const found = pickDemo(await repo.listTracks());
    if (found) return { id: found.id, created: false };
    const r = await buildDemoTrack(accountId, DEMO_PACK, 'IT desk demo', { autoDemo: true });
    const winner = pickDemo(await repo.listTracks());
    if (winner && winner.id !== r.id) { await repo.deleteTrack(r.id); return { id: winner.id, created: false }; }
    return { id: r.id, created: true };
  }

  // ------------------------------------------------------------------ views (what the UI may see)
  // During practice the real ticket key stays hidden: the trainee sees "Practice case N" (its place in the track). The debrief reveals the key.
  const traineeCaseView = (pc, { label = 'Practice case', reveal = false } = {}) => ({ id: pc.id, key: reveal ? pc.key : label, label, requestType: pc.requestType, summary: pc.summary, opening: pc.customer?.opening || '', customerName: pc.debrief?.[0]?.author || 'Customer' });
  // newDetails: how many customer details this turn drew out (a count only; reactions such as "Connected!" do not count).
  // Leads in a preview also see which details came out, as text from the customer card.
  // The grader's reasoning (why) can hint at the fix, so it is held back until the run has ended.
  /**
   * Confluence pages (PAGE-<id>) cited in these turns' grades that the viewer cannot open. The grader reads pages as the
   * app, so a grade could quote a sentence from a page the trainee may not read: the viewer's own Confluence access
   * decides (checked as the user, one CQL call; when the check fails, every cited page counts as hidden).
   */
  const hiddenPages = async (turns) => {
    const ids = [...new Set(turns.flatMap((t) => (t.grade?.errors || []).flatMap((e) => docIds(e.source))))].filter((id) => id.startsWith('PAGE-'));
    if (!ids.length) return new Set();
    let visible = new Set();
    try { visible = await confluenceUser.visibleIds(ids); } catch { visible = new Set(); }
    return new Set(ids.filter((id) => !visible.has(id)));
  };
  /** A grade error with its source text and the model's wording removed when it cites a page the viewer cannot open. */
  const hideSource = (hidden) => (e) => (hidden.size && docIds(e.source).some((id) => hidden.has(id))
    ? { ...e, source: '', reasoning: '', sourceVerbatim: false, sourceHidden: true } : e);
  const turnView = (t, { lead = false, pc = null, active = false, hidden = new Set() } = {}) => {
    const rel = t.released || [];
    const card = Object.fromEntries((pc?.customer?.facts || []).map((f) => [f.id, f]));
    const errors = (t.grade?.errors || []).map(hideSource(hidden));
    return {
      id: t.id, n: t.n, trainee: t.trainee, reply: t.reply, status: t.status, verdict: active && pc?.security ? null : t.verdict, mark: t.mark, kind: t.kind, // a per-turn verdict on a live Red Caller run tells genuine from attacker
      // the model's own wording (reasoning) and the grader's why can hint at the fix: both wait until the run has ended
      grade: t.grade ? { errors: active ? errors.map(({ reasoning, ...e }) => e) : errors, good: t.grade.good, ...(active ? {} : { why: t.grade.why }) } : null,
      error: t.status === 'failed' ? 'The model call failed. Send the reply again.' : null,
      newDetails: rel.filter((id) => card[id]?.kind !== 'reaction').length,
      ...(t.override ? { overridden: { note: t.override.note } } : {}),
      ...(lead ? { released: t.released, releasedFacts: rel.map((id) => ({ id, detail: card[id]?.detail || id, kind: card[id]?.kind || 'fact' })) } : {}),
    };
  };

  /**
   * Everything traineeStats reads, for many trainees in a fixed number of queries (graded turns stay per trainee):
   * runs, debrief views, readiness marks, assignments, track metadata, case metadata, and full cases (for picks).
   */
  const statsData = async (ids) => {
    const [runs, seen, marks, assigns, tracks] = await Promise.all([repo.runsForAccounts(ids), repo.debriefViewsFor(ids), repo.readyMarks(), repo.allAssignments(), repo.listTracks()]);
    const want = new Set(ids);
    const tracksOf = new Map(ids.map((a) => [a, []]));
    for (const a of assigns) if (want.has(a.accountId)) tracksOf.get(a.accountId).push(a.trackId);
    const trackById = Object.fromEntries(tracks.map((t) => [t.id, t]));
    const trackIds = [...new Set([...tracksOf.values()].flat())].filter((id) => trackById[id]);
    const casesByTrack = {};
    const ready = (await repo.casesForTracks(trackIds)).filter((c) => c.status === 'ready');
    for (const c of ready) (casesByTrack[c.trackId] ||= []).push(c);
    const full = Object.fromEntries((await repo.casesByIds(ready.map((c) => c.id), { full: true })).map((c) => [c.id, c]));
    return { runs, seen, marks, tracksOf, trackById, casesByTrack, full };
  };

  const service = {
    // ---------------------------------------------------------------- context
    async context(accountId) {
      const s = await settings.get();
      const isLead = await users.isLead(accountId);
      const leadReason = !isLead && users.leadReason ? await users.leadReason(accountId) : '';
      return { accountId, isLead, leadReason, canStartDemo: isLead || s.selfServeDemo, turnLimit: s.turnLimit, packs: PACKS.map((p) => ({ id: p.id, title: p.title, tickets: p.tickets.length })) };
    },

    // ---------------------------------------------------------------- trainee
    /**
     * Trainee home. A lead also sees every track they are not assigned to (assigned: false), so a lead on a fresh
     * site can practise at once. Trainees get "Case N" in key (label holds the same); leads get the real key.
     */
    async home(accountId) {
      const lead = await users.isLead(accountId);
      const s = await settings.get();
      const [mine, all, runs] = await Promise.all([repo.myTracks(accountId), repo.listTracks(), repo.runsFor(accountId)]);
      const trackById = Object.fromEntries(all.map((t) => [t.id, t]));
      const trackIds = [...new Set([...mine, ...(lead ? all.map((t) => t.id) : [])])].filter((id) => trackById[id]);
      const solved = new Set(runs.filter((r) => SUCCESS_STATUS.has(r.status)).map((r) => r.caseId)); // [red-caller hook] held counts as done
      const result = {}; // caseId -> 'solved' | 'held' (a solve wins over a hold)
      for (const r of runs) if (SUCCESS_STATUS.has(r.status) && result[r.caseId] !== 'solved') result[r.caseId] = r.status;
      // one query for the case metadata of every track; full cases only for the pick candidates, in one more query
      const byTrack = {};
      for (const c of await repo.casesForTracks(trackIds)) if (c.status === 'ready') (byTrack[c.trackId] ||= []).push(c);
      const tracks = [];
      const allCases = [];
      for (const id of trackIds) {
        const tr = trackById[id];
        const cases = byTrack[id] || [];
        if (!mine.includes(id) && !cases.length) continue;
        allCases.push(...cases);
        tracks.push({ id, name: tr.name, assigned: mine.includes(id), source: tr.source, packId: tr.settings?.packId, cases: cases.map((c) => ({ id: c.id, key: shownKey(c, lead), label: caseLabel(c), caseNo: c.caseNo, requestType: c.requestType, summary: c.summary, solved: solved.has(c.id), result: result[c.id] || null })) });
      }
      const graded = (await repo.gradedTurns(accountId)).filter((t) => !t.override);
      const spots = weakSpots(graded.map((t) => ({ errors: (t.grade?.errors || []).map((e) => e.type), requestType: t.requestType })));
      const caseById = Object.fromEntries(allCases.map((c) => [c.id, c]));
      const candidates = await repo.casesByIds(allCases.filter((c) => !solved.has(c.id)).map((c) => c.id), { full: true });
      return {
        isLead: lead,
        canStartDemo: lead || s.selfServeDemo,
        unassignedTracks: tracks.filter((t) => !t.assigned).length,
        tracks,
        runs: runs.slice(0, 30).map((r) => { const c = caseById[r.caseId]; return { id: r.id, caseId: r.caseId, status: r.status, turns: r.state.turns.length, startedAt: r.startedAt, endedAt: r.endedAt, key: c ? shownKey(c, lead) : undefined, label: c ? caseLabel(c) : undefined, summary: c?.summary }; }),
        weakSpots: spots,
        picks: nextPicks(orderLike(candidates, allCases), spots, solved).map((p) => ({ ...p, key: shownKey(caseById[p.caseId], lead), label: caseLabel(caseById[p.caseId]) })),
      };
    },

    /**
     * Judge / first-run path: build the IT desk demo track from prebuilt cases if there is none, assign the caller,
     * and open a practice run on a good first ticket. Idempotent: the same track and the same open run come back.
     * Returns {runId, trackId, caseId, created}. With {start: false}: {trackId, created} only.
     */
    async startDemo(accountId, { start = true } = {}) {
      const lead = await users.isLead(accountId);
      const s = await settings.get();
      if (!lead && !s.selfServeDemo) fail('forbidden', 'The demo is turned off on this site. Ask your team lead to assign a practice track.');
      const { id: trackId, created } = await ensureDemoTrack(accountId);
      if (!(await repo.myTracks(accountId)).includes(trackId)) await repo.assign(trackId, accountId, accountId);
      if (!start) return { trackId, created };
      const cases = (await repo.listCases(trackId)).filter((c) => c.status === 'ready');
      if (!cases.length) fail('busy', 'The demo track is still being built. Try again in a minute.');
      const first = cases.find((c) => c.key === DEMO_FIRST_TICKET) || cases[0];
      const run = await service.startRun(accountId, first.id);
      return { runId: run.id, trackId, caseId: first.id, created };
    },

    async startRun(accountId, caseId, { kind = 'practice' } = {}) {
      const c = await repo.getCase(caseId);
      if (!c || c.status !== 'ready') fail('not_found', 'This practice case is not ready.');
      const lead = await users.isLead(accountId);
      if (kind === 'preview' && !lead) fail('forbidden', 'Only leads can preview cases.');
      if (!lead && !(await repo.myTracks(accountId)).includes(c.trackId)) fail('forbidden', 'This case is not in a track assigned to you.');
      if (kind === 'practice') {
        const open = (await repo.runsFor(accountId)).find((r) => r.caseId === caseId && r.status === 'active');
        if (open) return service.runView(accountId, open.id);
      }
      const id = await repo.createRun({ caseId, trackId: c.trackId, accountId, kind });
      if (kind === 'practice') {
        // a double submit can open two runs: the oldest stays, a newer copy is removed
        const open = (await repo.runsFor(accountId)).filter((r) => r.caseId === caseId && r.status === 'active').map((r) => ({ ...r, at: r.startedAt })).sort(byAge);
        if (open[0] && open[0].id !== id) { await repo.deleteRun(id); return service.runView(accountId, open[0].id); }
      }
      return service.runView(accountId, id);
    },

    async runView(accountId, runId) {
      const run = await loadRunFor(accountId, runId);
      const c = await repo.getCase(run.caseId);
      const s = await settings.get();
      const lead = await users.isLead(accountId);
      const turns = await settleAll(await repo.turnsForRun(runId));
      const hidden = await hiddenPages(turns);
      return { id: run.id, kind: run.kind, status: run.status, startedAt: run.startedAt, endedAt: run.endedAt, turnLimit: s.turnLimit, caseLabel: caseLabel(c), case: traineeCaseView({ ...c, key: shownKey(c, lead) }, { label: caseLabel(c), reveal: true }), turns: turns.map((t) => turnView(t, { lead: lead && run.kind === 'preview', pc: c, active: run.status === 'active', hidden })) };
    },

    async send(accountId, runId, text, { inline = false } = {}) {
      const run = await loadRunFor(accountId, runId);
      if (run.accountId !== accountId) fail('forbidden', 'Only the trainee can reply in this run.');
      if (run.status !== 'active') fail('closed', 'This run has ended.');
      const msg = String(text || '').trim().slice(0, MAX_MSG);
      if (!msg) fail('bad_request', 'Write a reply first.');
      const turns = await settleAll(await repo.turnsForRun(runId));
      if (turns.some((t) => t.status === 'pending')) fail('busy', 'The customer is still answering your last reply.');
      const s = await settings.get();
      if (run.kind === 'practice' || run.kind === 'preview') await checkCap(s);
      const done = turns.filter(answered).length;
      if (done >= s.turnLimit) fail('closed', 'Turn limit reached.');
      // a failed turn is replaced by the new one
      const n = done + 1;
      const c = await repo.getCase(run.caseId);
      const id = await repo.addTurn({ runId, n, accountId, requestType: c.requestType, trainee: msg });
      // a double send can insert two pending turns: the oldest stays, a newer one is removed and the caller hears "busy"
      const pending = (await repo.turnsForRun(runId)).filter((t) => t.status === 'pending').map((t) => ({ ...t, at: t.createdAt })).sort(byAge);
      if (pending[0] && pending[0].id !== id) { await repo.deleteTurn(id); fail('busy', 'The customer is still answering your last reply.'); }
      if (inline) return service.runInline(id, inline.waitMs || INLINE_WAIT_MS); // MCP, Rovo and the resolver wait for the answer
      try {
        await enqueue.runTurn(id);
      } catch (e) {
        // never leave a turn pending that no consumer will pick up
        await repo.failTurn(id, `Could not queue the turn: ${e?.message || e}`);
        fail('queue_failed', 'Ride-Along could not pass your reply to the customer just now. Send it again.');
      }
      return { turnId: id };
    },

    /**
     * Run a turn in this invocation, but return after waitMs at most. On timeout the queue finishes the turn (a
     * 'replied' turn is graded there, a pending one answered there): {turnId, timedOut: true}.
     */
    async runInline(turnId, waitMs = INLINE_WAIT_MS) {
      const claim = newClaim();
      const work = service.processTurn(turnId, { claim });
      let timer;
      const timeout = new Promise((res) => { timer = setTimeout(() => res('timeout'), waitMs); });
      const r = await Promise.race([work, timeout]);
      clearTimeout(timer);
      if (r !== 'timeout') return { turnId };
      work.catch(() => {});
      // give the claim back so the queue worker can take the turn; this worker drops its late answer (it no longer holds the claim)
      try { await repo.releaseTurn(turnId, claim); } catch (e) { console.error('could not release an inline turn', e); }
      try { await enqueue.runTurn(turnId); } catch (e) { console.error('could not queue the rest of an inline turn', e); }
      return { turnId, timedOut: true };
    },

    async getTurn(accountId, turnId) {
      const t = await settle(await repo.getTurn(turnId));
      if (!t) fail('not_found', 'Turn not found.');
      const run = await loadRunFor(accountId, t.runId);
      const pc = await repo.getCase(run.caseId);
      return { turn: turnView(t, { lead: run.kind === 'preview', pc, active: run.status === 'active', hidden: await hiddenPages([t]) }), runStatus: run.status };
    },

    /** The caller's newest practice run (optionally only an active or only an ended one). For chat and MCP clients. */
    async latestRun(accountId, { active } = {}) {
      const runs = (await repo.runsFor(accountId)).filter((r) => active == null || (r.status === 'active') === active);
      return runs[0] || null;
    },

    /** The caller's active practice runs, latest activity (last reply, else start) first. For chat and MCP clients. */
    async activeRuns(accountId) {
      const runs = (await repo.runsFor(accountId)).filter((r) => r.status === 'active');
      if (!runs.length) return [];
      const [last, cases] = await Promise.all([repo.lastTurnAt(runs.map((r) => r.id)), repo.casesByIds(runs.map((r) => r.caseId))]);
      const byId = Object.fromEntries(cases.map((c) => [c.id, c]));
      return runs.map((r) => ({ id: r.id, caseId: r.caseId, label: caseLabel(byId[r.caseId]), summary: byId[r.caseId]?.summary || '', turns: r.state.turns.length, startedAt: r.startedAt, lastActivityAt: Math.max(r.startedAt, last.get(r.id) || 0), replied: last.has(r.id) }))
        // same millisecond: a reply is newer activity than a start
        .sort((a, b) => b.lastActivityAt - a.lastActivityAt || b.replied - a.replied || b.startedAt - a.startedAt)
        .map(({ replied, ...r }) => r);
    },

    async endRun(accountId, runId) {
      const run = await loadRunFor(accountId, runId);
      if (run.status === 'active') await repo.endRun(runId, 'ended');
      return service.runView(accountId, runId);
    },

    async debrief(accountId, runId) {
      const run = await loadRunFor(accountId, runId);
      if (run.status === 'active') fail('closed', 'Finish or end the run to see the real ticket.');
      // the trainee has now seen the real ticket: later solves of this case no longer count for readiness
      if (run.kind === 'practice' && run.accountId === accountId) await repo.markDebriefSeen(accountId, run.caseId);
      const c = await repo.getCase(run.caseId);
      const turns = (await repo.turnsForRun(runId)).filter(answered);
      const hidden = await hiddenPages(turns);
      return {
        case: { ...traineeCaseView(c, { label: caseLabel(c), reveal: true }), ...(c.security ? { security: { attacker: !!c.security.attacker } } : {}) }, status: run.status,
        realThread: c.debrief, resolution: c.resolution,
        myRun: { opening: c.customer.opening, turns: turns.map((t) => turnView(t, { pc: c, hidden })) },
        facts: factTimeline(c, turns.map((t) => t.released)),
      };
    },

    /**
     * KB panel search: KB articles and SOPs (kind 'kb' or 'sop'). Demo tracks: the track's own documents. Jira tracks:
     * the pages linked to the case and the track's SOP pages that the trainee can open in Confluence (checked as the
     * user; nothing is listed if that check fails), plus a search inside the configured KB space only (as the user).
     */
    async searchKb(accountId, runId, q) {
      const run = await loadRunFor(accountId, runId);
      const tr = await repo.getTrack(run.trackId);
      const excerpt = (k) => String(k.body || '').slice(0, 180);
      if (tr.source === 'demo') {
        const docs = [...tr.kb.map((k) => ({ ...k, kind: 'kb' })), ...(tr.sop || []).map((k) => ({ ...k, kind: 'sop' }))];
        const idx = new BM25(Object.fromEntries(docs.map((k) => [k.id, `${k.title} ${k.body}`])));
        const ids = String(q || '').trim() ? idx.search(q, 8) : docs.map((k) => k.id);
        return ids.map((id) => docs.find((k) => k.id === id)).map((k) => ({ id: k.id, title: k.title, excerpt: excerpt(k), kind: k.kind }));
      }
      const pc = await repo.getCase(run.caseId);
      const stored = [...(pc.kbArticles || []).map((k) => ({ ...k, kind: 'kb' })), ...(tr.sop || []).map((k) => ({ ...k, kind: 'sop' }))];
      let visible = new Set();
      if (stored.length) { try { visible = await confluenceUser.visibleIds(stored.map((k) => k.id)); } catch { visible = new Set(); } }
      const own = stored.filter((k) => visible.has(k.id)).map((k) => ({ id: k.id, title: k.title, excerpt: excerpt(k), kind: k.kind }));
      const words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
      const ownHits = words.length ? own.filter((k) => words.some((w) => `${k.title} ${k.excerpt}`.toLowerCase().includes(w))) : own;
      const s = await settings.get();
      if (!s.kbSpaceKey || !words.length) return ownHits;
      let hits = [];
      try { hits = await confluenceUser.search(q, { spaceKey: s.kbSpaceKey, limit: 6 }); } catch { hits = []; }
      return [...ownHits, ...hits.filter((h) => !ownHits.some((o) => o.id === h.id)).map((h) => ({ ...h, kind: 'kb' }))].slice(0, 8);
    },

    /**
     * One KB article or SOP: {id, title, body, kind}. Demo tracks: the track's documents. Jira tracks: a page linked to
     * the case or one of the track's SOP pages, read again as the user (never the copy the app read), or a page inside
     * the configured KB space. Never any other page.
     */
    async kbArticle(accountId, runId, id) {
      const run = await loadRunFor(accountId, runId);
      const tr = await repo.getTrack(run.trackId);
      const want = String(id || '').trim().toUpperCase();
      if (tr.source === 'demo') {
        const kb = tr.kb.find((k) => k.id === want);
        if (kb) return { ...kb, kind: 'kb' };
        const sop = (tr.sop || []).find((k) => k.id === want);
        return sop ? { ...sop, kind: 'sop' } : fail('not_found', 'Article not found.');
      }
      const page = `PAGE-${want.replace(/^PAGE-/, '')}`;
      if (!/^PAGE-\d+$/.test(page)) fail('not_found', 'Article not found.');
      const pc = await repo.getCase(run.caseId);
      const stored = (pc.kbArticles || []).find((k) => k.id === page) ? 'kb' : (tr.sop || []).find((k) => k.id === page) ? 'sop' : null;
      if (stored) {
        let fresh = null;
        try { fresh = await confluenceUser.page(page.slice(5)); } catch { fresh = null; }
        if (!fresh) fail('not_found', 'You cannot open this page in Confluence.');
        return { ...fresh, kind: stored };
      }
      const s = await settings.get();
      if (!s.kbSpaceKey) fail('not_found', 'This article is not linked to the practice ticket.');
      let hit;
      try { hit = await confluenceUser.page(page.slice(5), { spaceKey: s.kbSpaceKey }); } catch { hit = null; }
      if (!hit) fail('not_found', 'This article is not in the knowledge base space.');
      return { ...hit, kind: 'kb' };
    },

    // ---------------------------------------------------------------- background: one practice turn
    /**
     * One worker per turn: the worker claims the turn first (repo.claimTurn) and skips it when another worker holds it.
     * It saves its answer only while it still holds the claim (an inline worker that ran out of time gave it back).
     */
    async processTurn(turnId, { claim = newClaim() } = {}) {
      const t = await repo.getTurn(turnId);
      const needsGrade = t?.status === 'replied' && !t.grade;
      if (!t || (t.status !== 'pending' && !needsGrade)) return { skipped: true };
      if (!(await repo.claimTurn(turnId, claim))) return { skipped: true, claimed: false };
      if (needsGrade) return service.gradeTurn(t, claim);
      try {
        const run = await repo.getRun(t.runId);
        const pc = await repo.getCase(run.caseId);
        const track = await repo.getTrack(run.trackId);
        const s = await settings.get();
        const { llm, quick, usage: jobUsage } = await modelsForJob(s);
        const state = run.state;
        const kbPool = await kbPoolFor(track, pc, t.trainee);
        const factKind = Object.fromEntries((pc.customer.facts || []).map((f) => [f.id, f.kind]));
        // [red-caller hook] security drill cases (pc.security) run the attacker/genuine flow in src/engine/solved.js
        const customerPart = pc.security ? redCallerTurn(pc, kbPool, track.sop, state, t.trainee, llm, quick) : (async () => {
          const picked = await reveal(pc.customer, state, t.trainee, quick);
          const { kind } = picked;
          let verdict = null, why = '';
          if (kind === 'fix_proposal') ({ verdict, why } = await solvedCheck(pc, kbPool, state, t.trainee, quick));
          // a reaction ("it works now!") only comes out when the fix really solved it
          const release = picked.release.filter((id) => factKind[id] !== 'reaction' || verdict === 'solved');
          const r = await speak(pc.customer, state, t.trainee, release, llm, verdict);
          return { ...r, release, kind, verdict, why };
        })();
        // the grade starts at the same time, but the customer reply is saved (and shown) as soon as it is ready
        const gradePart = (run.kind === 'preview' ? Promise.resolve(null) : gradeReply(pc, kbPool, track.sop, { turns: state.turns, replies: state.replies }, t.trainee, llm))
          .catch((e) => ({ failed: e.message || String(e) }));
        const cust = await customerPart;
        // the turn was failed meanwhile (stale after 3 minutes) or another worker took it: drop this answer. The write itself
        // checks the claim, so a worker that lost it between a check and the write cannot overwrite the other worker's answer.
        if (!(await repo.saveReplyIfClaimed(turnId, claim, { reply: cust.reply, released: cust.release, kind: cust.kind, verdict: cust.verdict }))) { gradePart.catch(() => {}); return { stale: true }; }
        await repo.saveRunState(run.id, cust.state, run.usage);
        if (END_STATUS[cust.verdict]) await repo.endRun(run.id, END_STATUS[cust.verdict]); // [red-caller hook] also breached / held / refused
        else if (cust.state.turns.length >= s.turnLimit) await repo.endRun(run.id, pc.security?.attacker && cust.state.sec?.pushes > 0 ? 'held' : 'limit'); // [red-caller hook] an attacker never got in
        const grade = await gradePart;
        const ok = grade && !grade.failed ? grade : null;
        if (!(await repo.saveGradeIfClaimed(turnId, claim, { grade: ok, mark: ok?.mark || null }))) return { done: true, verdict: cust.verdict, graded: false }; // the queue grades it
        const u = jobUsage();
        const usage = { calls: run.usage.calls + u.calls, input: run.usage.input + u.input, output: run.usage.output + u.output };
        await repo.saveRunState(run.id, cust.state, usage);
        return { done: true, verdict: cust.verdict };
      } catch (e) {
        await repo.failTurnIfClaimed(turnId, claim, e.message || String(e));
        return { failed: true, error: e.message };
      }
    },

    /** Grade a turn whose customer reply is saved but whose grade never landed (an inline turn that ran out of time). */
    async gradeTurn(t, claim = null) {
      const holds = async () => { const cur = await repo.getTurn(t.id); return cur?.status === 'replied' && (claim == null || cur.claimedAt === claim); };
      try {
        const run = await repo.getRun(t.runId);
        if (run.kind === 'preview') { await repo.saveGrade(t.id, { grade: null, mark: null }); return { done: true }; }
        const pc = await repo.getCase(run.caseId);
        const track = await repo.getTrack(run.trackId);
        const s = await settings.get();
        const { llm } = await modelsForJob(s);
        const kbPool = await kbPoolFor(track, pc, t.trainee);
        const i = Math.max(0, t.n - 1); // the conversation before this turn
        const grade = await gradeReply(pc, kbPool, track.sop, { turns: run.state.turns.slice(0, i), replies: run.state.replies.slice(0, i) }, t.trainee, llm);
        const ok = grade && !grade.failed ? grade : null;
        if (claim != null) { if (!(await repo.saveGradeIfClaimed(t.id, claim, { grade: ok, mark: ok?.mark || null }))) return { stale: true }; }
        else { if (!(await holds())) return { stale: true }; await repo.saveGrade(t.id, { grade: ok, mark: ok?.mark || null }); }
        return { done: true, graded: !!ok };
      } catch (e) {
        if (claim != null) await repo.saveGradeIfClaimed(t.id, claim, { grade: null, mark: null });
        else if (await holds()) await repo.saveGrade(t.id, { grade: null, mark: null });
        return { failed: true, error: e.message };
      }
    },

    // ---------------------------------------------------------------- lead: tracks and cases
    async listTracks(accountId) {
      await requireLead(accountId);
      const tracks = await repo.listTracks();
      const [cases, assigns] = await Promise.all([repo.casesForTracks(tracks.map((t) => t.id)), repo.allAssignments()]);
      return tracks.map((tr) => {
        const mine = cases.filter((c) => c.trackId === tr.id);
        const count = (st) => mine.filter((c) => c.status === st).length;
        return { id: tr.id, name: tr.name, source: tr.source, packId: tr.settings?.packId || null, jql: tr.jql, status: tr.status, createdAt: tr.createdAt, cases: { total: mine.length, ready: count('ready'), building: count('queued') + count('building'), failed: count('failed'), skipped: count('skipped'), removed: count('removed') }, assignees: assigns.filter((a) => a.trackId === tr.id).length };
      });
    },

    async previewJql(accountId, jql) {
      await requireLead(accountId);
      const keys = await deps.jsmUser.searchKeys(jql, 10);
      return { sample: keys };
    },

    async createTrack(accountId, { name, source, packId, jql, projectKey, allowSensitive = false }) {
      await requireLead(accountId);
      const s = await settings.get();
      const trackSettings = { allowSensitive: !!allowSensitive, packId: packId || null };
      if (source === 'demo') return buildDemoTrack(accountId, packId, name, trackSettings);
      if (source !== 'jsm') fail('bad_request', 'Pick a source.');
      if (!String(jql || '').trim()) fail('bad_request', 'Enter a JQL filter of solved tickets.');
      const keys = await deps.jsmUser.searchKeys(jql, s.maxCasesPerTrack);
      if (!keys.length) fail('bad_request', 'The JQL filter found no tickets.');
      let sop = [];
      const sopSpace = s.sopSpaceKey || s.kbSpaceKey;
      // SOPs are read only from a configured space, never by label across the whole site
      if (sopSpace) { try { sop = await deps.confluence.sops({ label: s.sopLabel, spaceKey: sopSpace }); } catch { sop = []; } }
      const id = await repo.createTrack({ name: name || 'Practice track', source, projectKey, jql, settings: trackSettings, sop, kb: [], createdBy: accountId });
      const caseIds = [];
      // the raw summary is not stored: it may hold personal data until the case is cleaned
      for (const k of keys) caseIds.push(await repo.addCase({ trackId: id, key: k.key, requestType: '', summary: '' }));
      await enqueue.buildCase(caseIds);
      return { id, cases: caseIds.length, sops: sop.length };
    },

    async deleteTrack(accountId, trackId) {
      await requireLead(accountId);
      for (const c of await repo.listCases(trackId)) await settings.deletePiiMap(c.id).catch(() => {});
      await repo.deleteTrack(trackId);
      return { ok: true };
    },

    async trackDetail(accountId, trackId) {
      await requireLead(accountId);
      const tr = await repo.getTrack(trackId) || fail('not_found', 'Track not found.');
      const cases = await repo.listCases(trackId, { full: true });
      const assignees = await repo.trackAssignees(trackId);
      const names = await users.names(assignees.filter((a) => !isSample(a)));
      for (const a of assignees) if (isSample(a)) names[a] = sampleName(a);
      return {
        id: tr.id, name: tr.name, source: tr.source, jql: tr.jql, status: tr.status, sops: tr.sop.length,
        cases: cases.map((c) => ({ id: c.id, key: c.key, requestType: c.requestType, summary: c.summary, status: c.status, score: c.score, error: c.error, reasons: c.value?.reasons || [], facts: c.customer?.facts?.length || 0 })),
        assignees: assignees.map((a) => ({ accountId: a, name: names[a] || a })),
      };
    },

    async caseDetail(accountId, caseId) {
      await requireLead(accountId);
      const c = await repo.getCase(caseId) || fail('not_found', 'Case not found.');
      return { id: c.id, key: c.key, requestType: c.requestType, summary: c.summary, status: c.status, value: c.value, customer: c.customer ? { persona: c.customer.persona, opening: c.customer.opening, facts: c.customer.facts, secretCount: c.customer.secret.length } : null, resolution: c.resolution, debrief: c.debrief, kbUsed: c.kbUsed };
    },

    async setCaseStatus(accountId, caseId, status) {
      await requireLead(accountId);
      if (!['ready', 'removed'].includes(status)) fail('bad_request', 'Bad status.');
      const c = await repo.getCase(caseId) || fail('not_found', 'Case not found.');
      if (status === 'ready' && !c.customer) fail('bad_request', 'This case was not built.');
      await repo.setCaseStatus(caseId, status);
      return { ok: true };
    },

    async retryCase(accountId, caseId) {
      await requireLead(accountId);
      await repo.setCaseStatus(caseId, 'queued');
      await enqueue.buildCase([caseId]);
      return { ok: true };
    },

    // ---------------------------------------------------------------- background: build one case
    async buildCase(caseId) {
      const row = await repo.getCase(caseId);
      if (!row || !['queued', 'building'].includes(row.status)) return { skipped: true };
      await repo.setCaseStatus(caseId, 'building');
      const track = await repo.getTrack(row.trackId);
      const s = await settings.get();
      try {
        let ticket, kbArticles = [];
        if (track.source === 'demo') {
          ticket = packById(track.settings.packId).tickets.find((t) => t.key === row.key);
        } else {
          ticket = await deps.jsmApp.loadTicket(row.key);
          if (ticket.kb_used.length) kbArticles = await deps.confluence.pages(ticket.kb_used);
        }
        const value = practiceValue(ticket, { allowSensitive: track.settings.allowSensitive, sensitive: s.sensitiveTypes });
        // skipped cases keep no summary text: it was never cleaned
        if (!value.usable) {
          await repo.saveCase(caseId, { key: ticket.key, requestType: ticket.request_type, summary: '', value }, 'skipped');
        } else {
          const { llm } = await modelsForJob(s);
          const shared = [...track.kb, ...track.sop].map((d) => `${d.id} ${d.title || ''}\n${d.body || ''}`).join('\n');
          const { pc, sensitive } = await buildPracticeCase(ticket, llm, { keep: s.keepTerms, shared, allowSensitive: track.settings.allowSensitive, sensitive: s.sensitiveTypes });
          if (!pc) {
            const why = `holds ${sensitive.map((x) => ({ card: 'a payment card number', iban: 'a bank account number (IBAN)', ssn: 'a social security number' }[x] || x)).join(', ')}`;
            await repo.saveCase(caseId, { key: ticket.key, requestType: ticket.request_type, summary: '', value: { ...value, usable: false, reasons: [...(value.reasons || []), why] } }, 'skipped');
          } else {
            if (kbArticles.length) pc.kbArticles = kbArticles;
            // the real -> fake personal-data map is not stored anywhere (data minimisation)
            await repo.saveCase(caseId, pc, 'ready');
          }
        }
      } catch (e) {
        await repo.failCase(caseId, e.message || String(e));
      }
      const left = (await repo.listCases(row.trackId)).filter((c) => ['queued', 'building'].includes(c.status)).length;
      if (!left) await repo.setTrackStatus(row.trackId, 'ready');
      return { done: true };
    },

    // ---------------------------------------------------------------- lead: people
    async searchUsers(accountId, q) { await requireLead(accountId); return users.search(q); },

    async assign(accountId, trackId, accountIds) {
      await requireLead(accountId);
      for (const a of accountIds || []) await repo.assign(trackId, a, accountId);
      return service.trackDetail(accountId, trackId);
    },
    async unassign(accountId, trackId, traineeId) {
      await requireLead(accountId);
      await repo.unassign(trackId, traineeId);
      return service.trackDetail(accountId, trackId);
    },

    /**
     * Stats for one trainee (lead or the trainee themselves).
     * Grades a lead overrode are left out of marks, weak spots and readiness. Readiness counts only solves made
     * before the trainee opened that case's debrief (the real ticket); firstTry* count each case's first attempt.
     */
    async traineeStats(viewerId, traineeId, pre = null) {
      const lead = viewerId !== traineeId ? (await requireLead(viewerId), true) : await users.isLead(viewerId);
      const data = pre || await statsData([traineeId]);
      const runs = data.runs.get(traineeId) || [];
      const ended = runs.filter((r) => r.status !== 'active');
      const solvedRuns = runs.filter((r) => SUCCESS_STATUS.has(r.status)); // [red-caller hook] held counts as a success
      const allGraded = await repo.gradedTurns(traineeId);
      const graded = allGraded.filter((t) => !t.override);
      const spots = weakSpots(graded.map((t) => ({ errors: (t.grade?.errors || []).map((e) => e.type), requestType: t.requestType })));
      const marks = graded.map((t) => t.mark);
      const solvedCases = new Set(solvedRuns.map((r) => r.caseId));
      const seen = data.seen.get(traineeId) || new Map();
      const honestSolves = new Set(solvedRuns.filter((r) => !seen.has(r.caseId) || (r.endedAt ?? r.startedAt) <= seen.get(r.caseId)).map((r) => r.caseId));
      // first attempt per case: attempt 1, or the oldest run when the attempt number is missing
      const firstByCase = new Map();
      for (const r of [...runs].sort((a, b) => a.startedAt - b.startedAt)) {
        const cur = firstByCase.get(r.caseId);
        if (!cur || (r.attempt === 1 && cur.attempt !== 1)) firstByCase.set(r.caseId, r);
      }
      const firsts = [...firstByCase.values()].filter((r) => r.status !== 'active');
      const firstTrySolved = firsts.filter((r) => SUCCESS_STATUS.has(r.status)).length;
      const tracks = [];
      const marksConfirmed = data.marks.filter((m) => m.accountId === traineeId);
      const pool = [];
      for (const tid of data.tracksOf.get(traineeId) || []) {
        const tr = data.trackById[tid]; if (!tr) continue;
        const cases = data.casesByTrack[tid] || [];
        pool.push(...cases);
        const reps = ended.filter((r) => r.trackId === tid).length; // practice reps on this track so far
        tracks.push({ id: tid, name: tr.name, ...readiness(cases.map((c) => c.id), honestSolves, marks), confirmed: marksConfirmed.some((m) => m.trackId === tid), reps });
      }
      const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, c) => a + c, 0) / xs.length) * 10) / 10 : null);
      const poolById = Object.fromEntries(pool.map((c) => [c.id, c]));
      const candidates = pool.filter((c) => !solvedCases.has(c.id)).map((c) => data.full[c.id]).filter(Boolean);
      return {
        accountId: traineeId, sample: isSample(traineeId), runs: runs.length, ended: ended.length, solved: solvedRuns.length,
        firstTryEnded: firsts.length, firstTrySolved,
        firstTrySolveRate: firsts.length ? Math.round((firstTrySolved / firsts.length) * 100) : null,
        gradedTurns: allGraded.length, overriddenTurns: allGraded.length - graded.length,
        // KB/SOP mistakes the grader caught in practice in the last 7 days (overridden grades left out)
        mistakesWeek: graded.filter((t) => t.createdAt >= now() - 7 * 86400000).reduce((a, t) => a + (t.grade?.errors?.length || 0), 0),
        solveRate: ended.length ? Math.round((solvedRuns.length / ended.length) * 100) : null,
        turnsToSolve: avg(solvedRuns.map((r) => r.state.turns.length)),
        greenRate: marks.length ? Math.round((marks.filter((m) => m === 'green').length / marks.length) * 100) : null,
        weakSpots: spots, tracks,
        picks: nextPicks(candidates, spots, solvedCases).map((p) => ({ ...p, key: shownKey(poolById[p.caseId], lead), label: caseLabel(poolById[p.caseId]) })),
        endedAt: ended.map((r) => r.endedAt || r.startedAt),
        recentRuns: runs.slice(0, 10).map((r) => ({ id: r.id, caseId: r.caseId, status: r.status, turns: r.state.turns.length, startedAt: r.startedAt })),
        cost: runs.reduce((a, r) => ({ calls: a.calls + r.usage.calls, input: a.input + r.usage.input, output: a.output + r.usage.output }), { calls: 0, input: 0, output: 0 }),
      };
    },

    async dashboard(accountId) {
      await requireLead(accountId);
      const ids = [...new Set((await repo.allAssignments()).map((a) => a.accountId))];
      // sample trainees are named here; their fake ids never go to Jira
      const [names, data] = await Promise.all([users.names(ids.filter((id) => !isSample(id))), statsData(ids)]);
      const trainees = [];
      for (const id of ids) trainees.push({ name: isSample(id) ? sampleName(id) : (names[id] || id), ...(await service.traineeStats(accountId, id, data)) });
      const graded = trainees.reduce((a, t) => a + t.gradedTurns, 0);
      const overrides = trainees.reduce((a, t) => a + t.overriddenTurns, 0);
      const firstEnded = trainees.reduce((a, t) => a + t.firstTryEnded, 0);
      const firstSolved = trainees.reduce((a, t) => a + t.firstTrySolved, 0);
      // the numbers a lead reads first: practice volume, who is ready, and how many reps it took
      const weekAgo = now() - 7 * 86400000;
      const repsWeek = trainees.reduce((a, t) => a + t.endedAt.filter((at) => at >= weekAgo).length, 0);
      const trackRows = trainees.flatMap((t) => t.tracks);
      const readyReps = trackRows.filter((tr) => tr.ready || tr.confirmed).map((tr) => tr.reps).sort((x, y) => x - y);
      const median = readyReps.length ? readyReps[Math.floor((readyReps.length - 1) / 2)] : null;
      const summary = {
        trainees: trainees.length,
        repsWeek,
        readyConfirmed: trainees.filter((t) => t.tracks.some((tr) => tr.confirmed)).length,
        readyPending: trainees.filter((t) => t.tracks.some((tr) => tr.ready && !tr.confirmed)).length,
        repsToReady: median,
        overrideRate: graded ? Math.round((overrides / graded) * 100) : null,
        firstTrySolveRate: firstEnded ? Math.round((firstSolved / firstEnded) * 100) : null,
        sampleTrainees: trainees.filter((t) => t.sample).length,
        // sample trainees only exist while a lead has the sample team loaded, so they count only then
        mistakesCaughtWeek: trainees.reduce((a, t) => a + t.mistakesWeek, 0),
      };
      return { trainees, overrides, gradedTurns: graded, summary, sampleLoaded: summary.sampleTrainees > 0 };
    },

    async confirmReady(accountId, traineeId, trackId) {
      await requireLead(accountId);
      await repo.confirmReady(traineeId, trackId, accountId);
      return { ok: true };
    },

    /** A lead marks a grade as wrong. The turn then leaves marks, weak spots, readiness and the override rate. */
    async overrideGrade(accountId, turnId, note) {
      await requireLead(accountId);
      const t = await repo.getTurn(turnId);
      if (!t) fail('not_found', 'Turn not found.');
      if (t.status !== 'done' || !t.grade) fail('bad_request', 'This reply has no grade to override.');
      await repo.overrideGrade(turnId, accountId, String(note || '').slice(0, 1000));
      return { ok: true, turnId, overridden: { note: String(note || '').slice(0, 1000) } };
    },
    async clearOverride(accountId, turnId) {
      await requireLead(accountId);
      await repo.clearOverride(turnId);
      return { ok: true, turnId };
    },

    // ---------------------------------------------------------------- lead: sample team
    /** Fictional, labelled trainees ("Sample: Alex Kim") with finished runs on the IT desk demo track. Replaces an older sample. */
    async loadSampleTeam(accountId) {
      await requireLead(accountId);
      await repo.deleteAccountsWithPrefix(SAMPLE_PREFIX);
      const { id: trackId } = await ensureDemoTrack(accountId);
      const track = await repo.getTrack(trackId);
      const cases = (await repo.listCases(trackId, { full: true })).filter((c) => c.status === 'ready' && c.customer);
      if (!cases.length) fail('busy', 'The demo track is still being built. Try again in a minute.');
      // a few multi-row INSERTs (not one call per row), so the resolver stays well inside its 25 s limit
      const rows = { assignments: [], runs: [], turns: [], debriefViews: [], readiness: [] };
      const reqType = Object.fromEntries(cases.map((c) => [c.id, c.requestType]));
      for (const { person, runs, debriefSeen } of sampleTeamPlan(cases, [...track.kb, ...track.sop], now())) {
        rows.assignments.push({ trackId, accountId: person.id, by: accountId });
        for (const r of runs) {
          const runIndex = rows.runs.push({ caseId: r.caseId, trackId, accountId: person.id, status: r.status, state: r.state, startedAt: r.startedAt, endedAt: r.endedAt, attempt: r.attempt }) - 1;
          r.turns.forEach((t, i) => rows.turns.push({ runIndex, n: i + 1, accountId: person.id, requestType: reqType[r.caseId], trainee: t.trainee, reply: t.reply, released: t.released, kind: t.kind, verdict: t.verdict, grade: t.grade, mark: t.mark, createdAt: t.createdAt }));
        }
        for (const v of debriefSeen) rows.debriefViews.push({ accountId: person.id, caseId: v.caseId, at: v.at });
        if (person.confirmed) rows.readiness.push({ accountId: person.id, trackId, by: accountId });
      }
      await repo.insertSampleRows(rows);
      const runCount = rows.runs.length;
      return { trackId, trainees: SAMPLE_PEOPLE.length, runs: runCount };
    },
    /** Delete every sample row (assignments, runs, turns, overrides, readiness, debrief views). Real data is untouched. */
    async removeSampleTeam(accountId) {
      await requireLead(accountId);
      const runs = await repo.deleteAccountsWithPrefix(SAMPLE_PREFIX);
      return { ok: true, runsDeleted: runs };
    },

    async getSettings(accountId) {
      await requireLead(accountId);
      const s = await settings.get();
      const models = await modelsFor(s);
      // read-only extras (saveSettings ignores them): the models in use and today's model calls
      const provider = deps.providerInfo ? deps.providerInfo() : { provider: 'forge', providerLabel: 'Forge LLMs (Atlassian-hosted Claude)' };
      return { ...s, modelsInUse: models, modelProvider: provider, llmCallsToday: await repo.llmCalls(today(now())) };
    },
    /** Lead only: one short model call, to check the model setup on a live site. Counts against the daily cap. */
    async testModel(accountId) {
      await requireLead(accountId);
      const s = await settings.get();
      await checkCap(s);
      const { llm } = await modelsForJob(s);
      const t0 = now();
      try {
        const text = await llm.text('You are a test. Answer in five words or fewer.', 'Say that the connection works.');
        return { ok: true, model: llm.model, ms: now() - t0, sample: String(text || '').slice(0, 80) };
      } catch (e) {
        if (e instanceof AppError) throw e;
        return { ok: false, model: llm.model, ms: now() - t0, error: String(e?.message || e).slice(0, 300) };
      }
    },
    async saveSettings(accountId, patch) { await requireLead(accountId); return settings.save(patch || {}); },

    // ---------------------------------------------------------------- scheduled
    async cleanup() {
      const s = await settings.get();
      const deleted = await repo.deleteRunsBefore(now() - s.retentionDays * 86400000);
      await repo.deleteOrphans(today(now() - 90 * 86400000));
      return { deleted };
    },
  };
  return service;
}
