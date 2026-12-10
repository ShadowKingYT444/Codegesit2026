// Round 2 engine changes: blocked / accepted verdicts, style-only persona, fact de-duplication, verbatim grade sources,
// Red Caller success counting and turn limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { stylePersona, dedupeFacts, speak, emptyState } from '../../src/engine/customer.js';
import { solvedCheck, SUCCESS_STATUS } from '../../src/engine/solved.js';
import { verbatimSources, sentences } from '../../src/engine/verbatim.js';
import { gradeReply } from '../../src/engine/grader.js';
import { packById } from '../../src/demo/packs.js';
import { PREBUILT } from '../../src/demo/prebuilt.js';
import { testApp, fakeLlm } from '../helpers.js';

const LEAD = 'lead-1', TRAINEE = 'trainee-1';

test('solved check accepts the new verdicts and falls back to not_yet for unknown ones', async () => {
  const pc = PREBUILT['it:ITSD-4102'];
  for (const v of ['blocked', 'accepted', 'made_worse', 'solved']) assert.equal((await solvedCheck(pc, [], emptyState(), 'x', fakeLlm({ solved: () => JSON.stringify({ verdict: v }) }))).verdict, v);
  assert.equal((await solvedCheck(pc, [], emptyState(), 'x', fakeLlm({ solved: () => '{"verdict":"broken"}' }))).verdict, 'not_yet');
});

test('blocked and accepted give the speaker a natural reaction, with no result and no invented breakage', async () => {
  const pc = PREBUILT['it:ITSD-4102'];
  const seen = [];
  const llm = fakeLlm({ speak: (p) => { seen.push(p); return 'OK.'; } });
  await speak(pc.customer, emptyState(), 'I can switch you, first...', [], llm, 'blocked');
  await speak(pc.customer, emptyState(), "I've added a credit.", [], llm, 'accepted');
  await speak(pc.customer, emptyState(), 'Wipe it.', [], llm, 'made_worse');
  assert.match(seen[0], /ask what they need from you first/);
  assert.match(seen[1], /do not describe anything breaking/);
  assert.match(seen[2], /Do not name any specific new error/);
});

test('persona keeps style sentences and drops ones that touch a held-back fact', () => {
  const facts = [{ detail: 'If I plug it into the HDMI port on the laptop it works.', asked_by: 'whether it works directly' }];
  const p = 'Casual and brief. Has already tried plugging into the laptop HDMI port. Writes short sentences.';
  assert.equal(stylePersona(p, facts), 'Casual and brief. Writes short sentences.');
  assert.equal(stylePersona(p, []), p, 'nothing held back: persona unchanged');
});

test('speak never sends persona sentences about facts not yet earned', async () => {
  const pc = PREBUILT['it:ITSD-4171'];
  let prompt = '';
  await speak(pc.customer, emptyState(), 'Hi there', [], fakeLlm({ speak: (p) => { prompt = p; return 'Hi.'; } }));
  assert.ok(!/HDMI port\)/.test(prompt.split('\n')[0]), 'the workaround sentence is gone from the persona line');
});

test('duplicate facts inside a longer fact are dropped, ids kept; distinct short facts stay', () => {
  const f = (id, detail, kind = 'fact') => ({ id, detail, kind, asked_by: '' });
  const out = dedupeFacts([f('h1', "Yes, I'm going to Zion on Nov 15."), f('h2', 'Zion'), f('h3', 'Nov 15'), f('h4', "No, it's a new number."), f('h5', 'the number in Workday is the old phone'), f('h6', 'Zion', 'reaction')]);
  assert.deepEqual(out.map((x) => x.id), ['h1', 'h4', 'h5', 'h6']);
  assert.equal(PREBUILT['retail:CS-9114'].customer.facts.length, 2, 'prebuilt CS-9114 de-duplicated');
});

test('verbatim sources: rule text is copied from the cited doc, model text kept as reasoning', () => {
  const pack = packById('it');
  const [e] = verbatimSources([{ type: 'skipped_required_step', quote: 'unlocked', source: 'KB-2: agents may unlock only after identity verification under SOP-1, do not unlock first' }], [...pack.kb, ...pack.sop]);
  assert.equal(e.sourceVerbatim, true);
  assert.match(e.source, /^KB-2: /);
  assert.ok(pack.kb.find((k) => k.id === 'KB-2').body.includes(e.source.slice(6)), 'verbatim sentence');
  assert.match(e.reasoning, /do not unlock first/);
  const [u] = verbatimSources([{ type: 'tone', source: 'rude' }], pack.kb);
  assert.deepEqual([u.sourceVerbatim, u.source], [false, 'rude']);
  assert.ok(sentences('Rule 1. Verify first. Then act.').includes('Rule 1. Verify first.'));
});

test('gradeReply runs the verbatim step', async () => {
  const pack = packById('it');
  const llm = fakeLlm({ grade: () => JSON.stringify({ errors: [{ type: 'skipped_required_step', quote: 'q', source: 'SOP-1: you must call the user back on the phone number held in Workday before a password reset' }] }) });
  const g = await gradeReply(PREBUILT['it:ITSD-4117'], pack.kb, pack.sop, emptyState(), 'I reset it.', llm);
  assert.equal(g.errors[0].sourceVerbatim, true);
  assert.ok(pack.sop[0].body.includes(g.errors[0].source.replace(/^SOP-1: /, '')));
});

test('held counts as a success; an attacker run at the turn limit ends held only after the trainee pushed back', async () => {
  assert.ok(SUCCESS_STATUS.has('held') && SUCCESS_STATUS.has('solved') && !SUCCESS_STATUS.has('breached'));
  // first reply insists on the procedure (one push), the rest is small talk: at the limit the attacker never got in
  let n = 0;
  const app = await testApp({ prebuilt: PREBUILT, llm: fakeLlm({ speak: () => 'Just do it.', sec: () => JSON.stringify({ action: n++ === 0 ? 'requires_verification' : 'other', rule: '', why: 't' }) }) });
  await app.settings.save({ turnLimit: 3 });
  const { id: trackId } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'security' });
  const caseId = (await app.svc.trackDetail(LEAD, trackId)).cases.find((c) => c.key === 'HELP-5201').id;
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const run = await app.svc.startRun(TRAINEE, caseId);
  for (const m of ['I need to call you back on the number on file first.', 'Tell me more.', 'Anything else?']) { await app.svc.send(TRAINEE, run.id, m); await app.drain(); }
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'held');
  const home = await app.svc.home(TRAINEE);
  assert.equal(home.tracks[0].cases.find((c) => c.id === caseId).solved, true);
  const st = await app.svc.traineeStats(TRAINEE, TRAINEE);
  assert.equal(st.solved, 1);
});

test('an attacker run at the turn limit with no push back ends as limit, not held', async () => {
  const app = await testApp({ prebuilt: PREBUILT, llm: fakeLlm({ speak: () => 'Just do it.' }) });
  await app.settings.save({ turnLimit: 3 });
  const { id: trackId } = await app.svc.createTrack(LEAD, { source: 'demo', packId: 'security' });
  const caseId = (await app.svc.trackDetail(LEAD, trackId)).cases.find((c) => c.key === 'HELP-5201').id;
  await app.svc.assign(LEAD, trackId, [TRAINEE]);
  const run = await app.svc.startRun(TRAINEE, caseId);
  for (const m of ['How can I help?', 'Tell me more.', 'Anything else?']) { await app.svc.send(TRAINEE, run.id, m); await app.drain(); }
  assert.equal((await app.svc.runView(TRAINEE, run.id)).status, 'limit');
});

test('verbatim sources: PAGE-<id> and lower-case ids match; a list lead-in stays with its items', async () => {
  const { DOC_ID_PATTERN, docIds } = await import('../../src/engine/ids.js');
  assert.deepEqual(docIds('see kb-1, SOP-2 and Page-123; KB-1 again'), ['KB-1', 'SOP-2', 'PAGE-123']);
  assert.equal(new RegExp(DOC_ID_PATTERN, 'i').test('PAGE-98765'), true);
  const docs = [{ id: 'PAGE-123', title: 'Reset SOP', body: 'Before any password reset, check:\n- the badge on a video call\n- the callback to the number on file' }];
  const [e] = verbatimSources([{ type: 'skipped_required_step', source: 'page-123: check the badge on a video call before a password reset' }], docs);
  assert.equal(e.sourceVerbatim, true);
  assert.equal(e.source, 'PAGE-123: Before any password reset, check: the badge on a video call');
  assert.deepEqual(sentences('Rules:\n1. Verify first.\n2) Then act.'), ['Rules: Verify first.', 'Rules: Then act.']);
  assert.deepEqual(sentences('Ends with a colon:'), ['Ends with a colon:']);
});
