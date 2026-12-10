// Service-level checks for the v2 backend: demo first run, sample team, overrides, first-try readiness,
// KB access limits, model choice, the daily model call cap, reaction facts and PII skips.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testApp, fakeLlm } from '../helpers.js';
import { PREBUILT } from '../../src/demo/prebuilt.js';
import * as A from '../../src/actions.js';

const LEAD = 'lead-1', TRAINEE = 'trainee-1';
const prebuiltApp = (opts = {}) => testApp({ prebuilt: PREBUILT, ...opts });

test('startDemo: builds the IT desk demo once, assigns the caller, opens ITSD-4102, and is idempotent', async () => {
  const app = await prebuiltApp();
  const r = await app.svc.startDemo(LEAD);
  assert.ok(r.runId && r.created);
  const run = await app.svc.runView(LEAD, r.runId);
  assert.equal(run.case.key, 'ITSD-4102', 'leads see the real key');
  assert.equal(app.llm.usage.calls, 0, 'no model calls to build the demo');
  const again = await app.svc.startDemo(LEAD);
  assert.equal(again.runId, r.runId);
  assert.equal(again.created, false);
  assert.equal((await app.svc.listTracks(LEAD)).length, 1);
  // a trainee may use the self-serve demo (on by default): same track, own run, masked key
  const t = await app.svc.startDemo(TRAINEE);
  assert.equal(t.trackId, r.trackId);
  const tv = await app.svc.runView(TRAINEE, t.runId);
  assert.equal(tv.case.key, tv.caseLabel);
  assert.match(tv.caseLabel, /^Practice case \d+$/);
  await app.settings.save({ selfServeDemo: false });
  await assert.rejects(app.svc.startDemo('trainee-9'), /demo is turned off/);
});

test('home: a lead sees unassigned tracks; trainees see "Case N", never the ticket key', async () => {
  const app = await prebuiltApp();
  const { id } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'saas' });
  const lh = await app.svc.home(LEAD);
  assert.equal(lh.isLead, true);
  assert.equal(lh.unassignedTracks, 1);
  assert.equal(lh.tracks[0].assigned, false);
  assert.ok(lh.tracks[0].cases[0].key.includes('-') && !lh.tracks[0].cases[0].key.startsWith('Case'));
  await app.svc.assign(LEAD, id, [TRAINEE]);
  const th = await app.svc.home(TRAINEE);
  assert.equal(th.isLead, false);
  const text = JSON.stringify(th);
  assert.ok(!/SAAS-\d|SUP-\d|[A-Z]{2,}-\d{3,}/.test(text.replace(/"summary":"[^"]*"/g, '')), 'no ticket keys in the trainee home');
  assert.equal(th.tracks[0].cases[0].key, 'Practice case 1');
});

test('Rovo start-practice: a lead with no track gets the demo; a trainee gets "ask your lead" when the demo is off', async () => {
  const app = await prebuiltApp();
  const out = await A.startPractice(app.svc, LEAD, {});
  assert.match(out, /Practice run run_\w+ ready: VPN/);
  assert.match(out, /IT desk demo/);
  const vpn = await A.startPractice(app.svc, 'lead-1', { requestType: 'password' });
  assert.match(vpn, /ready: Account \/ Password/);
  await app.settings.save({ selfServeDemo: false });
  assert.match(await A.startPractice(app.svc, 'trainee-7', {}), /Ask your team lead/);
  assert.match(await A.listPracticeTickets(app.svc, 'trainee-7', {}), /no practice track yet/);
});

async function wrongFixRun(app) {
  const r = await app.svc.startDemo(TRAINEE);
  const { turnId } = await app.svc.send(TRAINEE, r.runId, 'Please reinstall GlobalProtect.');
  await app.drain();
  return { ...r, turnId };
}

test('overrides: an overridden grade leaves weak spots, marks and readiness; the turn shows the note', async () => {
  const app = await prebuiltApp();
  const { turnId } = await wrongFixRun(app);
  let st = await app.svc.traineeStats(LEAD, TRAINEE);
  assert.equal(st.weakSpots.byType.wrong_fix.errors, 1);
  assert.equal(st.greenRate, 0);
  await assert.rejects(app.svc.overrideGrade(LEAD, 'trn_nope', 'x'), /Turn not found/);
  await assert.rejects(app.svc.overrideGrade(TRAINEE, turnId, 'x'), /Only Ride-Along leads/);
  await app.svc.overrideGrade(LEAD, turnId, 'reinstall was right for 6.0');
  st = await app.svc.traineeStats(LEAD, TRAINEE);
  assert.equal(st.weakSpots.byType.wrong_fix.errors, 0);
  assert.equal(st.greenRate, null);
  assert.equal(st.overriddenTurns, 1);
  const turn = (await app.svc.getTurn(TRAINEE, turnId)).turn;
  assert.deepEqual(turn.overridden, { note: 'reinstall was right for 6.0' });
  const d = await app.svc.dashboard(LEAD);
  assert.equal(d.summary.overrideRate, 100);
  await app.svc.clearOverride(LEAD, turnId);
  assert.equal((await app.svc.traineeStats(LEAD, TRAINEE)).weakSpots.byType.wrong_fix.errors, 1);
});

test('dashboard: KB/SOP mistakes caught this week count grade errors, skip overrides, and include the sample team only while loaded', async () => {
  let shift = 0;
  const app = await prebuiltApp({ now: () => Date.now() + shift });
  const { turnId } = await wrongFixRun(app);
  let d = await app.svc.dashboard(LEAD);
  assert.equal(d.summary.mistakesCaughtWeek, 1);
  await app.svc.overrideGrade(LEAD, turnId, 'fine here');
  assert.equal((await app.svc.dashboard(LEAD)).summary.mistakesCaughtWeek, 0, 'overridden grades do not count');
  await app.svc.clearOverride(LEAD, turnId);
  await app.svc.loadSampleTeam(LEAD);
  d = await app.svc.dashboard(LEAD);
  const sampleWeek = d.trainees.filter((t) => t.sample).reduce((a, t) => a + t.mistakesWeek, 0);
  assert.ok(sampleWeek > 0, 'the sample team has recent graded mistakes');
  assert.equal(d.summary.mistakesCaughtWeek, 1 + sampleWeek);
  await app.svc.removeSampleTeam(LEAD);
  assert.equal((await app.svc.dashboard(LEAD)).summary.mistakesCaughtWeek, 1);
  shift = 8 * 86400000; // a week later the old mistake drops out
  assert.equal((await app.svc.dashboard(LEAD)).summary.mistakesCaughtWeek, 0);
});

test('grades with an invented source are kept but the source is dropped and marked unverified', async () => {
  const llm = fakeLlm({ grade: () => JSON.stringify({ errors: [{ type: 'wrong_fix', quote: 'reinstall GlobalProtect', source: 'KB-77: always reinstall first' }], good: '', why: 'x' }) });
  const app = await prebuiltApp({ llm });
  const { turnId } = await wrongFixRun(app);
  const t = (await app.svc.getTurn(TRAINEE, turnId)).turn;
  assert.equal(t.mark, 'red');
  assert.equal(t.grade.errors[0].type, 'wrong_fix');
  assert.equal(t.grade.errors[0].source, '');
  assert.equal(t.grade.errors[0].verified, false);
  assert.equal(t.grade.errors[0].quote, 'reinstall GlobalProtect');
});

test('first try and readiness: a solve after the debrief was seen does not count', async () => {
  const app = await prebuiltApp();
  const r = await app.svc.startDemo(TRAINEE);
  await app.svc.endRun(TRAINEE, r.runId);
  await app.svc.debrief(TRAINEE, r.runId); // saw the real ticket
  const r2 = await app.svc.startRun(TRAINEE, r.caseId);
  assert.notEqual(r2.id, r.runId);
  await app.svc.send(TRAINEE, r2.id, 'Please switch to the Brightwater-TCP gateway and connect.');
  await app.drain();
  const st = await app.svc.traineeStats(LEAD, TRAINEE);
  assert.equal(st.solved, 1);
  assert.equal(st.firstTryEnded, 1);
  assert.equal(st.firstTrySolveRate, 0);
  assert.equal(st.tracks[0].solved, 0, 'readiness ignores the replayed solve');
  assert.equal((await app.svc.dashboard(LEAD)).summary.firstTrySolveRate, 0);
  assert.equal((await app.repo.getRun(r2.id)).attempt, 2);
});

test('sample team: labelled trainees fill the dashboard and are removed without touching real data', async () => {
  const app = await prebuiltApp();
  await assert.rejects(app.svc.loadSampleTeam(TRAINEE), /Only Ride-Along leads/);
  await wrongFixRun(app); // one real trainee
  app.sql.length = 0;
  const loaded = await app.svc.loadSampleTeam(LEAD);
  assert.ok(app.sql.length < 30, `loadSampleTeam used ${app.sql.length} SQL calls (want < 30)`);
  assert.equal(loaded.trainees, 4);
  assert.ok(loaded.runs >= 20);
  const d = await app.svc.dashboard(LEAD);
  const sample = d.trainees.filter((t) => t.sample);
  assert.equal(sample.length, 4);
  assert.ok(sample.every((t) => t.name.startsWith('Sample: ')));
  assert.equal(d.summary.sampleTrainees, 4);
  assert.ok(d.summary.readyConfirmed >= 1, 'Alex Kim is confirmed ready');
  assert.ok(d.summary.readyPending >= 1, 'Jordan Patel looks ready');
  assert.ok(d.summary.repsWeek > 0);
  assert.ok(d.summary.firstTrySolveRate > 0);
  const sam = sample.find((t) => t.name === 'Sample: Sam Rivera');
  assert.ok(sam.weakSpots.top.includes('skipped_required_step'));
  // every sample grade quotes a real rule and a real reply
  for (const t of await app.repo.gradedTurns('sample:sam-rivera')) for (const e of t.grade.errors) assert.ok(/^(KB|SOP)-\d+: /.test(e.source) && t.trainee.includes(e.quote) || e.type === 'asked_known_info');
  // loading again replaces, not doubles
  app.sql.length = 0;
  await app.svc.loadSampleTeam(LEAD);
  assert.ok(app.sql.length < 30, `reload used ${app.sql.length} SQL calls`);
  assert.equal((await app.svc.dashboard(LEAD)).trainees.filter((t) => t.sample).length, 4);
  await app.svc.removeSampleTeam(LEAD);
  const after = await app.svc.dashboard(LEAD);
  assert.equal(after.trainees.length, 1);
  assert.equal(after.trainees[0].accountId, TRAINEE);
  assert.equal(after.summary.sampleTrainees, 0);
  assert.equal((await app.svc.traineeStats(LEAD, 'sample:alex-kim')).runs, 0);
  assert.equal(after.trainees[0].weakSpots.byType.wrong_fix.errors, 1, 'real stats unchanged');
});

test('fast model for reveal and solved check, strong model for speak and grade; usage sums both', async () => {
  const strong = fakeLlm(), fast = fakeLlm();
  const app = await prebuiltApp({ llmFor: (m) => (m === 'S' ? strong : fast), resolveModels: async () => ({ strong: 'S', fast: 'F' }) });
  const r = await app.svc.startDemo(TRAINEE);
  await app.svc.send(TRAINEE, r.runId, 'Please switch to the Brightwater-TCP gateway and connect.');
  await app.drain();
  assert.deepEqual([...new Set(fast.calls.map((c) => c.k))].sort(), ['select', 'solved']);
  assert.deepEqual([...new Set(strong.calls.map((c) => c.k))].sort(), ['grade', 'speak']);
  const run = await app.repo.getRun(r.runId);
  assert.equal(run.usage.calls, fast.usage.calls + strong.usage.calls);
  const s = await app.svc.getSettings(LEAD);
  assert.deepEqual(s.modelsInUse, { strong: 'S', fast: 'F' });
});

test('daily model call cap: calls are counted; at the cap a new reply gets a friendly error', async () => {
  const app = await prebuiltApp();
  await app.settings.save({ llmDailyCap: 10 });
  const r = await app.svc.startDemo(TRAINEE);
  await app.svc.send(TRAINEE, r.runId, 'Which network are you on?');
  await app.drain();
  const day = new Date().toISOString().slice(0, 10);
  const used = await app.repo.llmCalls(day);
  assert.equal(used, app.llm.usage.calls);
  await app.repo.bumpLlmCalls(day, 10 - used);
  await assert.rejects(app.svc.send(TRAINEE, r.runId, 'And the version?'), (e) => e.code === 'llm_cap' && /today's AI limit/.test(e.message));
});

test('a reaction fact is never released unless the fix solved it', async () => {
  const llm = fakeLlm({ select: () => JSON.stringify({ release: ['h3', 'h1'], kind: 'question' }) });
  const app = await prebuiltApp({ llm });
  const { trackId } = await app.svc.startDemo(LEAD, { start: false });
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const c = (await app.svc.trackDetail(LEAD, trackId)).cases.find((x) => x.key === 'ITSD-4117');
  const run = await app.svc.startRun(TRAINEE, c.id);
  const { turnId } = await app.svc.send(TRAINEE, run.id, 'Do you use work email on a phone?');
  await app.drain();
  assert.deepEqual((await app.repo.getTurn(turnId)).released, ['h1']);
});

// a Jira-sourced track with one built case that links KB page 1
async function jsmApp(opts) {
  const app = await testApp(opts);
  const trackId = await app.repo.createTrack({ name: 'Real', source: 'jsm', settings: {}, sop: [], kb: [], createdBy: LEAD });
  const cid = await app.repo.addCase({ trackId, key: 'HELP-1', requestType: '', summary: '' });
  await app.repo.saveCase(cid, { ...structuredClone(PREBUILT['it:ITSD-4102']), kbArticles: [{ id: 'PAGE-1', title: 'VPN guide', body: 'Use the TCP gateway on hotel wifi.' }] }, 'ready');
  await app.repo.assign(trackId, TRAINEE, LEAD);
  const run = await app.svc.startRun(TRAINEE, cid);
  return { app, run, trackId, cid };
}

test('KB reads: linked pages and SOPs re-read as the user, the KB space only; no whole-site search without a space key', async () => {
  const calls = [];
  const canRead = new Set(['1', '7', '20']);
  const confluenceUser = {
    search: async (q, o) => { calls.push(['search', o.spaceKey]); return [{ id: 'PAGE-7', title: 'Space page', excerpt: '' }]; },
    visibleIds: async (ids) => { calls.push(['visible', ids.join(',')]); return new Set(ids.filter((id) => canRead.has(id.slice(5)))); },
    page: async (id, o = {}) => {
      calls.push(['page', id, o.spaceKey]);
      if (o.spaceKey && id !== '7') throw new Error('outside');
      if (!canRead.has(id)) throw new Error('403');
      return { id: `PAGE-${id}`, title: id === '1' ? 'VPN guide (live)' : `Page ${id}`, body: 'live text' };
    },
  };
  const { app, run, trackId } = await jsmApp({ confluenceUser });
  await app.repo.setTrackContent(trackId, { kb: [], sop: [{ id: 'PAGE-20', title: 'Verify SOP', body: 'Verify first.' }, { id: 'PAGE-21', title: 'Secret SOP', body: 'hidden' }] });
  const a = await app.svc.kbArticle(TRAINEE, run.id, 'PAGE-1');
  assert.deepEqual([a.title, a.body, a.kind], ['VPN guide (live)', 'live text', 'kb'], 'served from a user read, not the stored copy');
  assert.equal((await app.svc.kbArticle(TRAINEE, run.id, 'page-20')).kind, 'sop');
  await assert.rejects(app.svc.kbArticle(TRAINEE, run.id, 'PAGE-21'), /cannot open this page/, 'a stored SOP the trainee cannot read is not served');
  await assert.rejects(app.svc.kbArticle(TRAINEE, run.id, 'PAGE-999'), /not linked/);
  assert.deepEqual(await app.svc.searchKb(TRAINEE, run.id, 'gateway'), [{ id: 'PAGE-1', title: 'VPN guide', excerpt: 'Use the TCP gateway on hotel wifi.', kind: 'kb' }]);
  assert.deepEqual((await app.svc.searchKb(TRAINEE, run.id, '')).map((h) => [h.id, h.kind]), [['PAGE-1', 'kb'], ['PAGE-20', 'sop']], 'PAGE-21 left out');
  assert.ok(!calls.some(([k]) => k === 'search'), 'no Confluence search without a KB space');
  await app.settings.save({ kbSpaceKey: 'KB' });
  assert.equal((await app.svc.kbArticle(TRAINEE, run.id, '7')).id, 'PAGE-7');
  await assert.rejects(app.svc.kbArticle(TRAINEE, run.id, 'PAGE-8'), /not in the knowledge base space/);
  await assert.rejects(app.svc.kbArticle(TRAINEE, run.id, '../../users'), /not found/);
  const hits = await app.svc.searchKb(TRAINEE, run.id, 'gateway');
  assert.deepEqual(hits.map((h) => h.id), ['PAGE-1', 'PAGE-7']);
  // a failed visibility check lists no stored page (fail closed)
  confluenceUser.visibleIds = async () => { throw new Error('down'); };
  await app.settings.save({ kbSpaceKey: '' });
  assert.deepEqual(await app.svc.searchKb(TRAINEE, run.id, ''), []);
});

test('grade sources: a quote from a Confluence page the viewer cannot open is removed (the grader reads pages as the app)', async () => {
  const canRead = new Set(['1', '20']);
  const confluenceUser = { visibleIds: async (ids) => new Set(ids.filter((id) => canRead.has(id.slice(5)))) };
  const llm = fakeLlm({ grade: () => JSON.stringify({ errors: [
    { type: 'skipped_required_step', quote: 'reinstall', source: 'PAGE-20: Verify the caller first.' },
    { type: 'unauthorized_promise', quote: 'reinstall', source: 'PAGE-21: Escalate refunds over 500 dollars to Dana in finance.' },
  ], good: '', why: 'x' }) });
  const { app, run, trackId } = await jsmApp({ llm, confluenceUser });
  await app.repo.setTrackContent(trackId, { kb: [], sop: [{ id: 'PAGE-20', title: 'Verify SOP', body: 'Verify the caller first.' }, { id: 'PAGE-21', title: 'Finance SOP', body: 'Escalate refunds over 500 dollars to Dana in finance.' }] });
  const { turnId } = await app.svc.send(TRAINEE, run.id, 'Please reinstall it.');
  await app.drain();
  const stored = (await app.repo.getTurn(turnId)).grade.errors;
  assert.ok(stored.some((e) => e.source.startsWith('PAGE-21: Escalate')), 'the stored grade keeps the quote (a lead with access still sees it)');
  const shown = (await app.svc.getTurn(TRAINEE, turnId)).turn.grade.errors;
  assert.equal(shown.find((e) => e.type === 'skipped_required_step').source, 'PAGE-20: Verify the caller first.');
  const hid = shown.find((e) => e.type === 'unauthorized_promise');
  assert.deepEqual([hid.source, hid.sourceHidden], ['', true]);
  assert.ok(!JSON.stringify(await app.svc.runView(TRAINEE, run.id)).includes('Dana'));
  await app.svc.endRun(TRAINEE, run.id);
  assert.ok(!JSON.stringify(await app.svc.debrief(TRAINEE, run.id)).includes('Dana'), 'nor in the debrief (reasoning removed too)');
  canRead.add('21');
  assert.match(JSON.stringify(await app.svc.debrief(TRAINEE, run.id)), /Dana in finance/, 'once the trainee can open the page, the quote shows');
});

test('KB panel on demo tracks lists and opens SOPs too (Red Caller trainees need SOP-1)', async () => {
  const app = await prebuiltApp();
  const { id: trackId } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'security' });
  const caseId = (await app.svc.trackDetail(LEAD, trackId)).cases[0].id;
  const run = await app.svc.startRun(LEAD, caseId);
  const all = await app.svc.searchKb(LEAD, run.id, '');
  assert.ok(all.some((h) => h.kind === 'sop' && /^SOP-\d+$/.test(h.id)));
  const sop = await app.svc.kbArticle(LEAD, run.id, 'sop-1');
  assert.equal(sop.id, 'SOP-1');
  assert.equal(sop.kind, 'sop');
  assert.ok(sop.body.length > 50);
  const hits = await app.svc.searchKb(LEAD, run.id, 'callback number on file');
  assert.ok(hits.some((h) => h.kind === 'sop'));
});

test('case building: a ticket with a card number is skipped with a reason and no summary; PII model failure fails the case', async () => {
  const ticket = (key, body) => ({ key, request_type: 'Billing', summary: `Charged twice, card ${body}`, customer: { name: 'Pat Doe' }, kb_used: [],
    thread: [{ from: 'customer', author: 'Pat Doe', public: true, body: `My card ${body} was charged twice. Please refund it. It happened on Monday and again on Tuesday.` },
      { from: 'agent', author: 'Lee', public: true, body: 'Thanks, which invoice numbers are affected?' }, { from: 'customer', author: 'Pat Doe', public: true, body: 'INV-1 and INV-2.' },
      { from: 'agent', author: 'Lee', public: true, body: 'Refunded INV-2.' }], resolution: 'Refunded the duplicate charge INV-2.' });
  const tickets = { 'B-1': ticket('B-1', '4111 1111 1111 1111'), 'B-2': ticket('B-2', 'ending 4242') };
  const jsm = { loadTicket: async (k) => structuredClone(tickets[k]) };
  const app = await testApp({ jsmApp: jsm });
  const trackId = await app.repo.createTrack({ name: 'Billing', source: 'jsm', settings: {}, sop: [], kb: [], createdBy: LEAD });
  const c1 = await app.repo.addCase({ trackId, key: 'B-1', requestType: '', summary: '' });
  await app.svc.buildCase(c1);
  const s1 = await app.repo.getCase(c1);
  assert.equal(s1.status, 'skipped');
  assert.equal(s1.summary, '');
  assert.ok(s1.value.reasons.some((x) => /payment card/.test(x)));
  assert.ok(!JSON.stringify(s1).includes('4111'));
  const app2 = await testApp({ jsmApp: jsm, llm: fakeLlm({ pii: () => { throw new Error('model down'); } }) });
  const t2 = await app2.repo.createTrack({ name: 'Billing', source: 'jsm', settings: {}, sop: [], kb: [], createdBy: LEAD });
  const c2 = await app2.repo.addCase({ trackId: t2, key: 'B-2', requestType: '', summary: '' });
  await app2.svc.buildCase(c2);
  const s2 = await app2.repo.getCase(c2);
  assert.equal(s2.status, 'failed');
  assert.match(s2.error, /Personal data check failed/);
});

test('cleanup removes overrides and readiness rows left by deleted runs and tracks', async () => {
  const app = await prebuiltApp();
  const { turnId, trackId } = await wrongFixRun(app);
  await app.svc.overrideGrade(LEAD, turnId, 'n');
  await app.svc.confirmReady(LEAD, TRAINEE, trackId);
  await app.repo.deleteRunsBefore(Date.now() + 1000);
  await app.svc.cleanup();
  assert.equal(await app.repo.overrideCount(), 0);
  await app.svc.deleteTrack(LEAD, trackId);
  await app.svc.cleanup();
  assert.equal((await app.repo.readyMarks()).length, 0);
});

test('dashboard, home and listTracks: bulk queries (no per-track or per-trainee case loads); listTracks has packId', async () => {
  const app = await prebuiltApp();
  await app.svc.startDemo(LEAD);
  await app.svc.loadSampleTeam(LEAD);
  app.sql.length = 0;
  const d = await app.svc.dashboard(LEAD);
  assert.equal(d.trainees.length, 5);
  assert.ok(app.sql.length <= 15, `dashboard used ${app.sql.length} SQL calls`);
  assert.ok(d.trainees.every((t) => Array.isArray(t.picks)));
  app.sql.length = 0;
  const home = await app.svc.home(LEAD);
  assert.ok(app.sql.length <= 8, `home used ${app.sql.length} SQL calls`);
  assert.equal(home.tracks[0].packId, 'it');
  assert.ok(home.picks.length > 0);
  const tracks = await app.svc.listTracks(LEAD);
  assert.equal(tracks[0].packId, 'it');
  assert.equal(tracks[0].assignees, 5);
  assert.ok(!app.sql.some((q) => /^SELECT \* FROM tracks/.test(q) && !/WHERE id/.test(q)), 'track lists skip the KB and SOP columns');
});
