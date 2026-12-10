// Deploy hardening: schema setup without DDL on requests, stuck turns, inline guard, lead cache, JSM shapes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { testApp, fakeLlm } from '../helpers.js';
import { PREBUILT } from '../../src/demo/prebuilt.js';
import { MIGRATIONS, SCHEMA_VERSION, sqliteDriver } from '../../src/store/db.js';
import { makeSchema, VERSION_KEY, LOCK_KEY } from '../../src/store/schema.js';
import { sqlInt } from '../../src/store/repo.js';
import { memoryKv, makeSettings } from '../../src/store/settings.js';
import { STALE_TURN_MS } from '../../src/service.js';
import { makeUsers, LEAD_CACHE_MS } from '../../src/jira/users.js';
import { makeJsm, fromIssueComment, toTicket } from '../../src/jira/jsm.js';
import { sendPracticeReply } from '../../src/actions.js';

const LEAD = 'lead-1';

test('migrations are idempotent: every index uses IF NOT EXISTS, and running the list twice works', async () => {
  for (const [name, stmt] of MIGRATIONS) {
    if (/CREATE INDEX/i.test(stmt)) assert.match(stmt, /CREATE INDEX IF NOT EXISTS/, name);
    if (/CREATE TABLE/i.test(stmt)) assert.match(stmt, /CREATE TABLE IF NOT EXISTS/, name);
    if (/ADD COLUMN/i.test(stmt)) assert.match(stmt, /ADD COLUMN IF NOT EXISTS/, name);
  }
  const d1 = sqliteDriver(DatabaseSync);
  await d1.migrate(MIGRATIONS);
  // a fresh runner (nothing recorded) on the same database: every statement runs again without error
  const again = MIGRATIONS.map(([n, s]) => [`${n}_again`, s]);
  await d1.migrate(again);
  const cols = d1.db.prepare('PRAGMA table_info(runs)').all().map((c) => c.name);
  assert.ok(cols.includes('attempt'));
});

test('no bound LIMIT or OFFSET anywhere in the SQL (TiDB rejects LIMIT ? in prepared statements)', () => {
  const dir = new URL('../../src/store/', import.meta.url);
  for (const f of readdirSync(dir)) assert.doesNotMatch(readFileSync(new URL(f, dir), 'utf8'), /(LIMIT|OFFSET)\s+\?/i, f);
  assert.equal(sqlInt('25', 200), 25);
  assert.equal(sqlInt('1; DROP TABLE x', 200), 200);
  assert.equal(sqlInt(-3, 200), 200);
  assert.equal(sqlInt(1e9, 200), 10000);
});

function fakeDriver() {
  const d = { runs: 0, failFirst: 0, async migrate() { d.runs++; if (d.failFirst-- > 0) throw new Error('DDL rate limit'); } };
  return d;
}

test('schema: requests never run DDL; they queue one migration and get setting_up until the consumer has run', async () => {
  const kv = memoryKv(), driver = fakeDriver();
  let pushes = 0, t = 1000;
  const mk = () => makeSchema({ kv, driver, enqueueMigrate: async () => { pushes++; }, now: () => t, sleep: async () => {} });
  const req = mk();
  await assert.rejects(req.ensure(), (e) => e.code === 'setting_up');
  await assert.rejects(req.ensure(), (e) => e.code === 'setting_up');
  assert.equal(pushes, 1, 'one migration queued while the lock is fresh');
  assert.equal(driver.runs, 0, 'no DDL on the request path');
  t += 130000;
  await assert.rejects(req.ensure(), (e) => e.code === 'setting_up');
  assert.equal(pushes, 2, 'a stale lock queues again');
  // the consumer: retries a failed run (DDL rate limit), then stores the version and drops the lock
  driver.failFirst = 1;
  const consumer = mk();
  assert.deepEqual(await consumer.migrate(), { migrated: true, version: SCHEMA_VERSION });
  assert.equal(driver.runs, 2);
  assert.equal(await kv.get(VERSION_KEY), SCHEMA_VERSION);
  assert.equal(await kv.get(LOCK_KEY), undefined);
  await req.ensure(); // current now
  await req.ensure(); // and cached in the instance
  assert.equal((await consumer.migrate()).skipped, true);
  assert.equal(driver.runs, 2, 'a current schema runs no DDL');
  // a missing table resets the stored version
  assert.equal(await req.noteError(new Error("Table 'app.turns' doesn't exist")), true);
  await assert.rejects(req.ensure(), (e) => e.code === 'setting_up');
});

test('schema: the consumer gives up after the retry window so Forge retries the event', async () => {
  const kv = memoryKv(), driver = fakeDriver();
  driver.failFirst = 99;
  let t = 0;
  const s = makeSchema({ kv, driver, enqueueMigrate: async () => {}, now: () => t, retryMs: 60000, sleep: async (ms) => { t += ms; } });
  await assert.rejects(s.migrate(), /DDL rate limit/);
  assert.equal(await kv.get(VERSION_KEY), undefined);
});

async function demoRun(opts = {}) {
  const app = await testApp({ prebuilt: PREBUILT, ...opts });
  const { runId } = await app.svc.startDemo(LEAD);
  return { app, runId };
}

test('stuck turns: a pending turn older than 3 minutes counts as failed, so send() can go on', async () => {
  const realNow = Date.now;
  const { app, runId } = await demoRun();
  const { turnId } = await app.svc.send(LEAD, runId, 'Which network are you on?');
  app.jobs.length = 0;
  await assert.rejects(app.svc.send(LEAD, runId, 'Hello?'), /still answering/);
  try {
    Date.now = () => realNow() + STALE_TURN_MS + 5000;
    const view = await app.svc.getTurn(LEAD, turnId);
    assert.equal(view.turn.status, 'failed');
    assert.equal(view.turn.error, 'The model call failed. Send the reply again.');
    const next = await app.svc.send(LEAD, runId, 'Which network are you on?');
    assert.notEqual(next.turnId, turnId);
  } finally { Date.now = realNow; }
  // a late consumer run of the failed turn does nothing
  assert.deepEqual(await app.svc.processTurn(turnId), { skipped: true });
});

test('stuck turns: an enqueue failure fails the turn and says so', async () => {
  const { app, runId } = await demoRun({ enqueue: { buildCase: async () => {}, runTurn: async () => { throw new Error('queue down'); } } });
  await assert.rejects(app.svc.send(LEAD, runId, 'Which network are you on?'), (e) => e.code === 'queue_failed');
  const turns = await app.repo.turnsForRun(runId);
  assert.equal(turns[0].status, 'failed');
  // the trainee can send again (the queue is still down, so it fails again, but it is not "busy")
  await assert.rejects(app.svc.send(LEAD, runId, 'Which network are you on?'), (e) => e.code === 'queue_failed');
});

test('stuck turns: processTurn drops a late answer when the turn was failed meanwhile', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const llm = fakeLlm();
  const slow = { usage: llm.usage, model: 'slow', json: async (...a) => { await gate; return llm.json(...a); }, text: async (...a) => { await gate; return llm.text(...a); } };
  const { app, runId } = await demoRun({ llmFor: () => slow });
  const { turnId } = await app.svc.send(LEAD, runId, 'Which network are you on?');
  app.jobs.length = 0;
  const work = app.svc.processTurn(turnId);
  await app.repo.failTurn(turnId, 'No answer within 3 minutes.');
  release();
  assert.deepEqual(await work, { stale: true });
  assert.equal((await app.repo.getTurn(turnId)).status, 'failed');
  assert.equal((await app.repo.getRun(runId)).state.turns.length, 0, 'the late answer did not enter the conversation');
});

test('inline guard: after the wait the action returns what it has and the queue finishes the turn', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const llm = fakeLlm();
  const slow = { usage: llm.usage, model: 'slow', json: async (...a) => { await gate; return llm.json(...a); }, text: async (...a) => { await gate; return llm.text(...a); } };
  const { app, runId } = await demoRun({ llmFor: () => slow });
  const r = await app.svc.send(LEAD, runId, 'Which network are you on?', { inline: { waitMs: 20 } });
  assert.equal(r.timedOut, true);
  assert.deepEqual(app.jobs.at(-1), ['turn', r.turnId], 'the rest of the turn went to the queue');
  release();
  await app.drain();
  assert.ok(['done', 'replied'].includes((await app.repo.getTurn(r.turnId)).status));
});

test('inline guard: a turn whose reply is saved but grade is missing is graded by the queue', async () => {
  const { app, runId } = await demoRun();
  const { turnId } = await app.svc.send(LEAD, runId, 'Which network are you on?');
  app.jobs.length = 0;
  // simulate an inline run cut off after the reply was saved
  const t = await app.repo.getTurn(turnId);
  await app.repo.saveReply(turnId, { reply: 'Hotel wifi.', released: [], kind: 'question', verdict: null });
  const run = await app.repo.getRun(runId);
  await app.repo.saveRunState(runId, { ...run.state, turns: [t.trainee], replies: ['Hotel wifi.'] }, run.usage);
  const out = await app.svc.processTurn(turnId);
  assert.equal(out.done, true);
  const after = await app.repo.getTurn(turnId);
  assert.equal(after.status, 'done');
  assert.ok(after.grade);
});

test('Rovo send-practice-reply: answers inline and quotes the grade', async () => {
  const { app } = await demoRun();
  const text = await sendPracticeReply(app.svc, LEAD, { message: 'Which network are you on?' });
  assert.match(text, /^Customer: "/);
  assert.match(text, /Grade:/);
});

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

test('lead cache: module-level, 5 minutes, only answers from checks that worked', async () => {
  const settings = makeSettings(memoryKv());
  let calls = 0, t = 0, down = false;
  const cache = new Map();
  const jiraApp = async (path) => {
    calls++;
    if (down) throw new Error('network');
    if (path.startsWith('/rest/api/3/user/groups')) return res(200, [{ name: 'ride-along-leads' }]);
    return res(200, { globalPermissions: [] });
  };
  const mk = () => makeUsers(settings, { userContext: false, jiraApp, cache, now: () => t });
  assert.equal(await mk().isLead('g-1'), true);
  const n = calls;
  assert.equal(await mk().isLead('g-1'), true, 'a new instance (next invocation) reuses the answer');
  assert.equal(calls, n);
  t += LEAD_CACHE_MS + 1;
  down = true;
  assert.equal(await mk().isLead('g-1'), false, 'expired; the error answer is a no for now');
  down = false;
  assert.equal(await mk().isLead('g-1'), true, 'the error answer was not cached');
});

test('jsm: comments come from the platform API with internal flags; issuetype and viewpage links are read', async () => {
  const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });
  const paths = [];
  const pages = [
    { startAt: 0, maxResults: 2, total: 3, comments: [
      { body: adf('Which network are you on?'), jsdPublic: true, author: { accountId: 'agent-1', displayName: 'Sam' }, created: '2026-10-01T10:05:00.000+0000' },
      { body: adf('Hotel wifi'), jsdPublic: true, author: { accountId: 'cust-1', displayName: 'Pat' }, created: '2026-10-01T10:06:00.000+0000' },
    ] },
    { startAt: 2, maxResults: 2, total: 3, comments: [
      { body: adf('[resolution] Moved the user to the TCP gateway.'), jsdPublic: false, author: { accountId: 'agent-1', displayName: 'Sam' }, created: '2026-10-01T10:07:00.000+0000' },
    ] },
  ];
  const request = async (path) => {
    paths.push(path);
    if (path.startsWith('/rest/api/3/issue/ITSD-9?')) return res(200, { key: 'ITSD-9', fields: { summary: 'VPN', description: adf('VPN fails'), reporter: { accountId: 'cust-1', displayName: 'Pat' }, issuetype: { name: 'IT help' }, created: '2026-10-01T10:00:00.000+0000' } });
    if (path.startsWith('/rest/servicedeskapi/request/')) return res(404, {});
    if (path.includes('/comment?')) return res(200, pages.shift());
    if (path.endsWith('/remotelink')) return res(200, [{ object: { url: 'https://x.atlassian.net/wiki/pages/viewpage.action?pageId=777' } }]);
    return res(404, {});
  };
  const t = await makeJsm(request).loadTicket('ITSD-9');
  assert.ok(paths.some((p) => p.startsWith('/rest/api/3/issue/ITSD-9?') && p.includes('issuetype')));
  assert.ok(paths.every((p) => !p.includes('/servicedeskapi/request/ITSD-9/comment')));
  assert.equal(paths.filter((p) => p.includes('/comment?')).length, 2, 'paged by startAt/total');
  assert.equal(t.request_type, 'IT help');
  assert.deepEqual(t.thread.map((m) => m.from), ['customer', 'agent', 'customer']);
  assert.equal(t.resolution, 'Moved the user to the TCP gateway.');
  assert.deepEqual(t.kb_used, ['PAGE-777']);
  // the sd.public.comment property also marks an internal note
  assert.equal(fromIssueComment({ body: adf('x'), properties: [{ key: 'sd.public.comment', value: { internal: true } }] }).public, false);
  assert.equal(toTicket({ issue: { key: 'A-1', fields: { summary: 's' } }, req: null, comments: [], links: [{ object: { url: 'https://x/wiki/spaces/KB/pages/12/T' } }] }).kb_used[0], 'PAGE-12');
});

test('track names are cut to 200 characters (the column size)', async () => {
  const app = await testApp({ prebuilt: PREBUILT });
  const { id } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'it', name: 'x'.repeat(500) });
  assert.equal((await app.repo.getTrack(id)).name.length, 200);
});
