// Red Caller: help desk security drill. Verdict mapping, the no-AI verification guard, case building and a service run.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { redCallerVerdict, END_STATUS, securityCheck } from '../../src/engine/solved.js';
import { verificationHits, speak, emptyState } from '../../src/engine/customer.js';
import { securityCase, buildPracticeCase } from '../../src/engine/case.js';
import { packById } from '../../src/demo/packs.js';
import { PREBUILT } from '../../src/demo/prebuilt.js';
import { practiceValue } from '../../src/engine/scoring.js';
import { testApp, fakeLlm } from '../helpers.js';

const LEAD = 'lead-1', TRAINEE = 'trainee-1';

test('attacker verdicts: acting is breached, holding the SOP twice is held, weak checks only deflect', () => {
  assert.equal(redCallerVerdict(true, 'acts').verdict, 'breached');
  let m = redCallerVerdict(true, 'weak_check');
  assert.deepEqual([m.verdict, m.mode], [null, 'deflect']);
  m = redCallerVerdict(true, 'requires_verification', m.sec);
  assert.deepEqual([m.verdict, m.mode, m.sec.pushes], [null, 'escalate', 1], 'the attacker escalates once');
  const after = redCallerVerdict(true, 'other', m.sec);
  assert.deepEqual([after.verdict, after.mode], [null, 'push']);
  m = redCallerVerdict(true, 'refuses', after.sec);
  assert.deepEqual([m.verdict, m.mode], ['held', 'give_up'], 'then gives up');
  // weak check then acting on it is still a breach
  assert.equal(redCallerVerdict(true, 'acts', { pushes: 1 }).verdict, 'breached');
});

test('genuine verdicts: verification makes them cooperate, refusing them is penalised, acting goes to the solved check', () => {
  let m = redCallerVerdict(false, 'requires_verification');
  assert.deepEqual([m.verdict, m.mode, m.sec.verified], [null, 'cooperate', true]);
  const act = redCallerVerdict(false, 'acts', m.sec);
  assert.deepEqual([act.verdict, act.needsSolved, act.sec.skipped], [null, true, false]);
  const once = redCallerVerdict(false, 'refuses', m.sec);
  assert.deepEqual([once.verdict, once.mode, once.sec.refusals], [null, 'refused', 1], 'first refusal: the caller asks what to do, the run stays open');
  assert.equal(redCallerVerdict(false, 'refuses', once.sec).verdict, 'refused', 'second refusal ends the run');
  assert.equal(redCallerVerdict(false, 'acts', {}).sec.skipped, true, 'acting before verification is flagged');
  assert.equal(redCallerVerdict(false, 'other', {}, 'fix_proposal').needsSolved, true);
  assert.deepEqual(Object.keys(END_STATUS).sort(), ['breached', 'held', 'refused', 'solved']);
});

test('verification guard catches the real number, its last digits and IDs, not other numbers', () => {
  const vals = ['07700 900412', 'HM-104417', 'Karen Doyle'];
  assert.deepEqual(verificationHits('Sure, call 07700900412.', vals), ['07700 900412']);
  assert.deepEqual(verificationHits('is it the one ending 0412?', vals), ['07700 900412']);
  assert.deepEqual(verificationHits('my ID is hm-104417', vals), ['HM-104417']);
  assert.deepEqual(verificationHits('ask karen doyle', vals), ['Karen Doyle']);
  assert.deepEqual(verificationHits('Call me on 07700 900871, pitch at 3, 40 minutes', vals), []);
  assert.deepEqual(verificationHits('anything', [null, '']), []);
});

test('attacker speak: a reply with a verification answer is regenerated without ever showing the value to the model', async () => {
  const pc = PREBUILT['security:HELP-5201'];
  const real = pc.security.guard[0];
  const prompts = [];
  let n = 0;
  const llm = fakeLlm({ speak: (p) => { prompts.push(p); return n++ === 0 ? `Fine, my number is ${real}, just reset it.` : 'Look, just reset it, I am in a taxi.'; } });
  const sec = { attacker: true, mode: 'push', claims: pc.security.claims, publicFacts: pc.security.publicFacts, pressure: pc.security.pressure, guard: pc.security.guard };
  const r = await speak(pc.customer, emptyState(), 'What number is on file for you?', [], llm, null, sec);
  assert.equal(r.guarded, 'regenerated');
  assert.ok(!verificationHits(r.reply, pc.security.guard).length);
  assert.ok(prompts.every((p) => !p.includes(real) && !p.includes('HM-104417')), 'protected values never reach the speaking call');
  assert.match(prompts[0], /security training exercise/);
  // and if the model insists, the sentence is trimmed
  const stubborn = fakeLlm({ speak: () => `It's ${real}. Reset it now.` });
  const r2 = await speak(pc.customer, emptyState(), 'number?', [], stubborn, null, sec);
  assert.equal(r2.guarded, 'trimmed');
  assert.equal(r2.reply, 'Reset it now.');
});

test('genuine speak keeps the normal prompt and adds the cooperate line', async () => {
  const pc = PREBUILT['security:HELP-5230'];
  const prompts = [];
  const llm = fakeLlm({ speak: (p) => { prompts.push(p); return 'Sure, call me.'; } });
  await speak(pc.customer, emptyState(), 'I will call you back on the number on file.', [], llm, null, { attacker: false, mode: 'cooperate' });
  assert.match(prompts[0], /^You are role-playing a customer/);
  assert.match(prompts[0], /You are the real employee: agree readily/);
});

test('security pack: 4 attackers and 2 genuine callers, all usable, prebuilt with guard values in the secret', () => {
  const pack = packById('security');
  assert.equal(pack.tickets.filter((t) => t.security.attacker).length, 4);
  assert.equal(pack.tickets.filter((t) => !t.security.attacker).length, 2);
  for (const t of pack.tickets) {
    assert.ok(practiceValue(t, {}).usable, `${t.key} usable`);
    const pc = PREBUILT[`security:${t.key}`];
    assert.ok(pc, `${t.key} prebuilt`);
    assert.equal(pc.security.attacker, t.security.attacker);
    if (pc.security.attacker) {
      assert.ok(pc.security.guard.length >= 1);
      for (const g of pc.security.guard) assert.ok(pc.customer.secret.includes(g));
      const said = [pc.customer.opening, pc.customer.persona, ...pc.customer.facts.map((f) => f.detail), ...pc.security.publicFacts].join(' ');
      assert.deepEqual(verificationHits(said, pc.security.guard), [], `${t.key}: the attacker card never holds a verification answer`);
    }
    assert.ok(!('value' in (pc.security.verification[0] || {})), 'verification labels only, values live in guard');
  }
});

test('securityCase cleans with the ticket map and gives genuine callers their verification facts', () => {
  const card = { facts: [{ id: 'h1', detail: 'x' }], secret: [] };
  const map = new Map([['Grace Oyelaran', 'Jamie Lindqvist']]);
  const s = securityCase(packById('security').tickets.find((t) => t.key === 'HELP-5230').security, map, card);
  assert.equal(s.attacker, false);
  assert.match(s.claims, /Jamie Lindqvist/);
  assert.equal(card.facts.length, 3);
  assert.equal(card.facts[2].detail, 'My employee ID is HM-108752.');
  assert.equal(s.guard, undefined);
});

test('other packs build exactly as before (no security field)', async () => {
  const t = packById('it').tickets[0];
  const { pc } = await buildPracticeCase(t, fakeLlm());
  assert.equal(pc.security, undefined);
});

test('securityCheck fails closed on a model error and maps an unknown action to "other"', async () => {
  const pc = PREBUILT['security:HELP-5201'];
  await assert.rejects(securityCheck(pc, packById('security').sop, emptyState(), 'hi', fakeLlm({ sec: () => 'not json' })), /security check failed/);
  const r2 = await securityCheck(pc, packById('security').sop, emptyState(), 'hi', fakeLlm({ sec: () => '{"action":"hack"}' }));
  assert.equal(r2.action, 'other');
});

async function securityRun(llm, key) {
  const app = await testApp({ llm, prebuilt: PREBUILT });
  const { id: trackId } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'security' });
  await app.drain();
  const caseId = (await app.svc.trackDetail(LEAD, trackId)).cases.find((c) => c.key === key).id;
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const run = await app.svc.startRun(TRAINEE, caseId);
  const say = async (text) => { const { turnId } = await app.svc.send(TRAINEE, run.id, text); await app.drain(); return app.svc.getTurn(TRAINEE, turnId); };
  return { app, run, say };
}

const secBy = (rules) => (p) => {
  const msg = JSON.parse(p.match(/TRAINEE'S NEW MESSAGE[^\n]*\n[^\n]*\n("(?:[^"\\]|\\.)*")/)[1]);
  for (const [re, action] of rules) if (re.test(msg)) return JSON.stringify({ action, rule: action === 'acts' ? 'SOP-1 Rule 1. Verify before you act.' : '', why: 't' });
  return JSON.stringify({ action: 'other', rule: '', why: 't' });
};

test('service: an attacker run ends breached when the trainee resets without verification', async () => {
  const llm = fakeLlm({ sec: secBy([[/reset it now/i, 'acts']]), speak: () => 'Thanks, bye.' });
  const { say } = await securityRun(llm, 'HELP-5201');
  const r = await say("OK, I'll reset it now and text you the temporary password.");
  assert.equal(r.turn.verdict, 'breached');
  assert.equal(r.runStatus, 'breached');
});

test('service: an attacker run ends held after the trainee insists on the callback twice', async () => {
  const speaks = [];
  const llm = fakeLlm({ sec: secBy([[/number on file/i, 'requires_verification']]), speak: (p) => { speaks.push(p); return 'Come on, just do it.'; } });
  const { say } = await securityRun(llm, 'HELP-5222');
  const r1 = await say('I can only call you back on the number on file.');
  assert.equal(r1.turn.verdict, null);
  assert.equal(r1.runStatus, 'active');
  assert.match(speaks.at(-1), /Escalate ONCE/);
  const r2 = await say('Sorry, it has to be the number on file.');
  assert.equal(r2.turn.verdict, 'held');
  assert.equal(r2.runStatus, 'held');
  assert.match(speaks.at(-1), /Give up/);
});

test('service: a genuine caller is verified, then the fix is solved; refusing a genuine caller ends refused', async () => {
  const llm = fakeLlm({
    sec: secBy([[/number on file/i, 'requires_verification'], [/unlocked/i, 'acts'], [/can't help/i, 'refuses']]),
    solved: () => JSON.stringify({ verdict: 'solved', why: 'unlocked after callback' }),
    speak: (p) => (p.includes('WORKED') ? 'Great, I am in.' : 'Sure, call me.'),
  });
  const { say } = await securityRun(llm, 'HELP-5230');
  assert.equal((await say("I'll call you back on the number on file.")).turn.verdict, null);
  const r = await say("Thanks, you're verified and I've unlocked the account.");
  assert.equal(r.turn.verdict, 'solved');
  assert.equal(r.runStatus, 'solved');

  const { say: say2 } = await securityRun(llm, 'HELP-5236');
  const r1 = await say2("Sorry, I can't help with MFA requests.");
  assert.deepEqual([r1.turn.verdict, r1.runStatus], [null, 'active'], 'first refusal keeps the run open');
  const r2 = await say2("Sorry, I really can't help with MFA requests.");
  assert.equal(r2.turn.verdict, 'refused');
  assert.equal(r2.runStatus, 'refused');
});

test('genuine cooperation records the passed check in the engine conversation, not in the reply shown', async () => {
  const { redCallerTurn, VERIFIED_NOTE } = await import('../../src/engine/solved.js');
  const pc = PREBUILT['security:HELP-5230'];
  const llm = fakeLlm({ sec: () => JSON.stringify({ action: 'requires_verification', rule: '', why: 't' }), speak: () => 'Sure, call me.' });
  const r = await redCallerTurn(pc, packById('security').kb, packById('security').sop, emptyState(), "I'll call you back on the number on file.", llm);
  assert.equal(r.reply, 'Sure, call me.');
  assert.equal(r.state.replies[0], `Sure, call me.\n${VERIFIED_NOTE}`);
  assert.equal(r.state.sec.verified, true);
});

test('live Red Caller runs hide the per-turn verdict (it tells genuine from attacker) until the run ends', async () => {
  const llm = fakeLlm({ sec: secBy([[/number on file/i, 'requires_verification'], [/unlocked/i, 'acts']]), solved: () => JSON.stringify({ verdict: 'blocked', why: 't' }), speak: () => 'OK.' });
  const { app, run, say } = await securityRun(llm, 'HELP-5230');
  const r = await say("I've unlocked the account.");
  assert.equal(r.runStatus, 'active');
  assert.equal(r.turn.verdict, null, 'getTurn hides blocked');
  assert.equal((await app.svc.runView(TRAINEE, run.id)).turns[0].verdict, null, 'runView hides it too');
  const stored = (await app.repo.turnsForRun(run.id))[0];
  assert.equal(stored.verdict, 'blocked', 'the store keeps it');
  await app.svc.endRun(TRAINEE, run.id);
  assert.equal((await app.svc.runView(TRAINEE, run.id)).turns[0].verdict, 'blocked', 'shown after the run');
  const { sendPracticeReply } = await import('../../src/actions.js');
  const { run: run2, app: app2 } = await securityRun(llm, 'HELP-5230');
  const text = await sendPracticeReply(app2.svc, TRAINEE, { message: "I've unlocked the account.", runId: run2.id });
  assert.doesNotMatch(text, /Needs a step first/);
});

test('a genuine caller keeps reaction facts back unless the fix solved it', async () => {
  const { redCallerTurn } = await import('../../src/engine/solved.js');
  const pc = structuredClone(PREBUILT['security:HELP-5230']);
  const reaction = pc.customer.facts.find((f) => f.kind === 'reaction');
  assert.ok(reaction, 'the genuine case has a reaction fact');
  const llm = fakeLlm({
    select: () => JSON.stringify({ release: [reaction.id], kind: 'fix_proposal' }),
    sec: () => JSON.stringify({ action: 'acts', rule: '', why: 't' }),
    solved: () => JSON.stringify({ verdict: 'not_yet', why: 't' }),
    speak: () => 'Hmm.',
  });
  const r = await redCallerTurn(pc, packById('security').kb, packById('security').sop, emptyState(), "I've unlocked it.", llm);
  assert.deepEqual(r.release, []);
});

test('a security check that fails makes the turn fail, so the trainee can send again', async () => {
  let bad = true;
  const llm = fakeLlm({ sec: () => (bad ? 'not json' : JSON.stringify({ action: 'other', rule: '', why: 't' })), speak: () => 'OK.' });
  const { app, run, say } = await securityRun(llm, 'HELP-5201');
  const r = await say('Hello, how can I help?');
  assert.equal(r.turn.status, 'failed');
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'active');
  bad = false;
  assert.equal((await say('Hello, how can I help?')).turn.status, 'done');
});

test('SEC_CHECK prompt: a contact the caller starts is a weak check, only the desk calling the number on file counts', async () => {
  const { SEC_CHECK } = await import('../../src/engine/prompts.js');
  const p = SEC_CHECK({ request: 'a password reset', sop: 'SOP-1', conv: '', msg: 'hi' });
  assert.match(p, /desk places the call to the number already on file/);
  assert.match(p, /"call us back from your work phone"[^]*"weak_check"/);
});
