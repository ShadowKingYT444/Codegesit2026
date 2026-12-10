// Double submits and two workers on one turn: claims, check-after-insert.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { testApp, fakeLlm } from '../helpers.js';
import { PREBUILT } from '../../src/demo/prebuilt.js';

const LEAD = 'lead-1';

async function demoRun(opts = {}) {
  const app = await testApp({ prebuilt: PREBUILT, ...opts });
  const { runId } = await app.svc.startDemo(LEAD);
  return { app, runId };
}

test('claim: two workers on one turn, only one runs it', async () => {
  const llm = fakeLlm();
  const { app, runId } = await demoRun({ llm });
  const { turnId } = await app.svc.send(LEAD, runId, 'Which network are you on?');
  app.jobs.length = 0;
  const before = llm.calls.length;
  const [a, b] = await Promise.all([app.svc.processTurn(turnId), app.svc.processTurn(turnId)]);
  assert.equal([a, b].filter((r) => r.claimed === false).length, 1, 'one worker skipped');
  assert.equal([a, b].filter((r) => r.done).length, 1);
  assert.equal(llm.calls.slice(before).filter((c) => c.k === 'speak').length, 1, 'the customer spoke once');
  assert.equal((await app.repo.getRun(runId)).state.turns.length, 1);
  const t = await app.repo.getTurn(turnId);
  assert.equal(t.status, 'done');
  assert.ok(t.claimedAt > 0);
});

test('claim: the repo gives a turn to the first token only; a release lets the next one in', async () => {
  const { app, runId } = await demoRun();
  const { turnId } = await app.svc.send(LEAD, runId, 'Which network are you on?');
  assert.equal(await app.repo.claimTurn(turnId, 111), true);
  assert.equal(await app.repo.claimTurn(turnId, 222), false);
  await app.repo.releaseTurn(turnId, 222); // not the holder: no effect
  assert.equal(await app.repo.claimTurn(turnId, 333), false);
  await app.repo.releaseTurn(turnId, 111);
  assert.equal(await app.repo.claimTurn(turnId, 333), true);
});

test('inline timeout: the inline worker gives the claim back and drops its late answer; the queue answers once', async () => {
  let release;
  const gate = new Promise((r) => { release = r; });
  const llm = fakeLlm();
  let gated = true;
  const slow = { usage: llm.usage, model: 'slow', json: async (...a) => { if (gated) await gate; return llm.json(...a); }, text: async (...a) => { if (gated) await gate; return llm.text(...a); } };
  const { app, runId } = await demoRun({ llmFor: () => slow });
  const r = await app.svc.send(LEAD, runId, 'Which network are you on?', { inline: { waitMs: 20 } });
  assert.equal(r.timedOut, true);
  assert.equal((await app.repo.getTurn(r.turnId)).claimedAt, null, 'claim given back');
  gated = false;
  await app.drain(); // the queue worker claims and answers
  release(); // the inline worker wakes up late
  await new Promise((res) => setTimeout(res, 20));
  const run = await app.repo.getRun(runId);
  assert.equal(run.state.turns.length, 1, 'one answer in the conversation');
  assert.equal((await app.repo.getTurn(r.turnId)).status, 'done');
});

test('double send: two parallel sends keep one pending turn; the other caller hears busy', async () => {
  const { app, runId } = await demoRun();
  const out = await Promise.allSettled([app.svc.send(LEAD, runId, 'Which network?'), app.svc.send(LEAD, runId, 'Which network?')]);
  assert.equal(out.filter((o) => o.status === 'fulfilled').length, 1);
  assert.equal(out.find((o) => o.status === 'rejected').reason.code, 'busy');
  assert.equal((await app.repo.turnsForRun(runId)).length, 1);
});

test('double start: two parallel startRun calls on one case give one run; two first demo calls give one track', async () => {
  const app = await testApp({ prebuilt: PREBUILT });
  const [d1, d2] = await Promise.all([app.svc.startDemo(LEAD), app.svc.startDemo(LEAD)]);
  assert.equal(d1.trackId, d2.trackId);
  assert.equal((await app.repo.listTracks()).length, 1, 'one demo track');
  assert.equal(d1.runId, d2.runId);
  const caseId = d1.caseId;
  await app.svc.endRun(LEAD, d1.runId);
  const [r1, r2] = await Promise.all([app.svc.startRun(LEAD, caseId), app.svc.startRun(LEAD, caseId)]);
  assert.equal(r1.id, r2.id);
  assert.equal((await app.repo.runsFor(LEAD)).filter((r) => r.status === 'active').length, 1);
});

test('inline timeout: a reply write that lands after the claim was given back cannot overwrite the queue answer', async () => {
  let n = 0;
  const llm = fakeLlm({ speak: () => `reply ${++n}` });
  const { app, runId } = await demoRun({ llm });
  // the inline worker's reply write is slow (it passed every check, then its SQL call took a while): the 20 ms timeout
  // gives the turn back and the queue answers it before that write lands
  let release;
  const gate = new Promise((r) => { release = r; });
  let delayed = false;
  for (const name of ['saveReply', 'saveReplyIfClaimed']) {
    const orig = app.repo[name];
    if (orig) app.repo[name] = async (...a) => { if (!delayed) { delayed = true; await gate; } return orig(...a); };
  }
  const r = await app.svc.send(LEAD, runId, 'Which network are you on?', { inline: { waitMs: 20 } });
  assert.equal(r.timedOut, true);
  await app.drain(); // the queue worker answers and grades
  const shown = await app.repo.getTurn(r.turnId);
  assert.equal(shown.status, 'done');
  release(); // the inline write lands late
  await new Promise((s) => setTimeout(s, 50));
  const t = await app.repo.getTurn(r.turnId);
  assert.equal(t.status, 'done', 'not set back to replied');
  assert.equal(t.reply, shown.reply, 'the reply the trainee saw stays');
  const run = await app.repo.getRun(runId);
  assert.deepEqual(run.state.replies, [t.reply], 'the conversation holds that reply once');
});
