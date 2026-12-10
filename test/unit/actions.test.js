// The Rovo actions are also the MCP tools: a chat or MCP client can run a whole practice run with them.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testApp } from '../helpers.js';
import * as A from '../../src/actions.js';

const LEAD = 'lead-1', TRAINEE = 'trainee-1';

async function setup() {
  const app = await testApp();
  const { id } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'it', name: 'IT desk' });
  await app.drain();
  return { app, trackId: id };
}

test('MCP flow: list, start, reply (customer answer and grade come back in one call), debrief', async () => {
  const { app, trackId } = await setup();
  assert.match(await A.listPracticeTickets(app.svc, TRAINEE, {}), /no practice track yet/);
  await app.svc.assign(LEAD, trackId, [TRAINEE]);

  const list = await A.listPracticeTickets(app.svc, TRAINEE, {});
  assert.match(list, /IT desk:/);
  assert.match(list, /Practice case 1 \[VPN/);
  assert.ok(!list.includes('ITSD-'), 'real ticket keys stay hidden until the debrief');
  assert.match(await A.listPracticeTickets(app.svc, TRAINEE, { track: 'nothing' }), /No practice track matches/);

  assert.match(await A.sendPracticeReply(app.svc, TRAINEE, { message: 'hi' }), /no active practice run/);
  const start = await A.startPractice(app.svc, TRAINEE, { requestType: 'VPN' });
  assert.match(start, /Practice run run_\w+ ready: VPN/);
  assert.match(start, /send-practice-reply/);
  assert.ok(!start.includes('gp-portal-eu-01'), 'no agent-only words in the start text');

  const r1 = await A.sendPracticeReply(app.svc, TRAINEE, { message: 'Which network are you on right now?' });
  assert.match(r1, /Customer: ".*hotel guest wifi/);
  assert.match(r1, /Grade: good reply/);
  assert.equal(app.jobs.length, 0, 'inline turn: nothing left in the queue');

  const r2 = await A.sendPracticeReply(app.svc, TRAINEE, { message: 'Please reinstall GlobalProtect.' });
  assert.match(r2, /Grade: needs work/);
  assert.match(r2, /Wrong fix: you wrote "/);
  assert.match(r2, /Rule: KB-1/);

  const r3 = await A.sendPracticeReply(app.svc, TRAINEE, { message: 'Please switch to the Brightwater-TCP gateway and connect.' });
  assert.match(r3, /Run solved/);

  const d = await A.practiceDebrief(app.svc, TRAINEE, {});
  assert.match(d, /Debrief for ITSD-4102/);
  assert.match(d, /Result: solved/);
  assert.match(d, /What really fixed it:/);
});

test('debrief: an active run gets a progress summary; it ends only on an explicit end request (with or without its run id)', async () => {
  const { app, trackId } = await setup();
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  await A.startPractice(app.svc, TRAINEE, {});
  const run = await app.svc.latestRun(TRAINEE, { active: true });
  const prog = await A.practiceDebrief(app.svc, TRAINEE, {});
  assert.match(prog, /still open: 0 of 12 replies used/);
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'active', '"how am I doing" never ends the run');
  assert.match(await A.practiceDebrief(app.svc, TRAINEE, { runId: run.id }), /still open/, 'a run id alone never ends a run');
  assert.match(await A.practiceDebrief(app.svc, LEAD, { runId: run.id, endRun: true }), /still open/, 'a lead never ends a trainee run from chat');
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'active');
  const d = await A.practiceDebrief(app.svc, TRAINEE, { endRun: 'true' });
  assert.match(d, /Result: ended/);
  assert.match(d, /never asked for/);
});

test('chat with two active runs: a reply goes to the latest activity and says so; an end request asks which run', async () => {
  const { app, trackId } = await setup();
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const cases = (await app.svc.home(TRAINEE)).tracks[0].cases;
  const r1 = await app.svc.startRun(TRAINEE, cases[0].id);
  const r2 = await app.svc.startRun(TRAINEE, cases[1].id);
  const sent1 = await A.sendPracticeReply(app.svc, TRAINEE, { message: 'Which network are you on?', runId: r1.id });
  assert.match(sent1, /^Customer:/);
  assert.doesNotMatch(sent1, /active runs/, 'a run id needs no note');
  const runs = await app.svc.activeRuns(TRAINEE);
  assert.equal(runs[0].id, r1.id, 'latest activity first');
  const sent2 = await A.sendPracticeReply(app.svc, TRAINEE, { message: 'Which version do you have?' });
  assert.match(sent2, new RegExp(`Sent in Practice case \\d+, run ${r1.id}[^]*2 active runs[^]*${r2.id}`));
  assert.equal((await app.repo.turnsForRun(r1.id)).length, 2);
  assert.equal((await app.repo.turnsForRun(r2.id)).length, 0);
  const ask = await A.practiceDebrief(app.svc, TRAINEE, { endRun: true });
  assert.match(ask, /2 active practice runs. Tell me which one to end/);
  assert.equal((await app.svc.activeRuns(TRAINEE)).length, 2, 'nothing ended');
  assert.match(await A.practiceDebrief(app.svc, TRAINEE, {}), new RegExp(`Practice run ${r1.id}[^]*latest activity`));
  // the trainee answers "end r2" with its id: that run ends and is debriefed, the other stays open
  const ended = await A.practiceDebrief(app.svc, TRAINEE, { runId: r2.id, endRun: true });
  assert.match(ended, /Result: ended/);
  assert.deepEqual((await app.svc.activeRuns(TRAINEE)).map((r) => r.id), [r1.id]);
});

test('Rovo/MCP caller id comes from the platform context only, never from the payload', async () => {
  const { callerOf, contextKeys } = await import('../../src/actions.js');
  assert.equal(callerOf({ principal: { accountId: 'a-1' }, accountId: 'a-2' }), 'a-1');
  assert.equal(callerOf({ accountId: 'a-2' }), 'a-2');
  assert.equal(callerOf({}), null);
  assert.equal(callerOf(undefined), null);
  assert.equal(callerOf({ principal: { accountId: 42 } }), null);
  const keys = contextKeys({ principal: { accountId: 'secret-id' }, cloudId: 'c', installContext: 'ari' });
  assert.equal(keys, 'principal{accountId}, cloudId, installContext');
  assert.doesNotMatch(keys, /secret-id/);
});

test('getIntegrationInfo matches the manifest: agent name, action keys, MCP tools, admin path', async () => {
  const { readFileSync } = await import('node:fs');
  const { parse } = await import('yaml');
  const { integrationInfo } = await import('../../src/integration.js');
  const m = parse(readFileSync(new URL('../../manifest.yml', import.meta.url), 'utf8')).modules;
  const info = integrationInfo();
  assert.deepEqual(Object.keys(info), ['agentName', 'actions', 'mcpTools', 'adminPath']);
  assert.equal(info.agentName, m['rovo:agent'][0].name);
  assert.equal(info.agentName, 'Ride-Along Trainer');
  assert.deepEqual(info.actions, m['rovo:agent'][0].actions);
  assert.deepEqual(info.mcpTools, m['rovo:mcp'][0].tools);
  assert.match(info.adminPath, /Atlassian Administration > Apps/);
  info.actions.push('x');
  assert.equal(integrationInfo().actions.includes('x'), false);
});

test('list-practice-tickets labels a held Red Caller case "(held)", not "(solved)"', async () => {
  const { PREBUILT } = await import('../../src/demo/prebuilt.js');
  const { fakeLlm } = await import('../helpers.js');
  let n = 0;
  const app = await testApp({ prebuilt: PREBUILT, llm: fakeLlm({ speak: () => 'Fine, bye.', sec: () => JSON.stringify({ action: n++ < 2 ? 'requires_verification' : 'other', rule: '', why: 't' }) }) });
  const { id: trackId } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'security' });
  const caseId = (await app.svc.trackDetail(LEAD, trackId)).cases.find((c) => c.key === 'HELP-5201').id;
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const run = await app.svc.startRun(TRAINEE, caseId);
  for (const m of ['I must call you back on the number on file.', 'Sorry, only the number on file.']) { await app.svc.send(TRAINEE, run.id, m); await app.drain(); }
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'held');
  const list = await A.listPracticeTickets(app.svc, TRAINEE, {});
  assert.match(list, /\(held\)/);
  assert.doesNotMatch(list, /\(solved\)/);
});
