// Engine-level checks with no service: grade source verification, PII finds, model choice, lead check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyError, tokenOverlap, fuzzyContains } from '../../src/engine/grader.js';
import { regexFinds, luhn, ibanOk, cleanTicket, buildMap } from '../../src/engine/pii.js';
import { pickModels, modelLister, FALLBACK_MODEL } from '../../src/engine/models.js';
import { makeUsers } from '../../src/jira/users.js';
import { makeSettings, memoryKv } from '../../src/store/settings.js';
import { packById } from '../../src/demo/packs.js';
import { fakeLlm } from '../helpers.js';

const IT = packById('it');
const DOCS = [...IT.kb, ...IT.sop];
const REPLY = 'Please uninstall and reinstall GlobalProtect, that usually fixes it.';

test('grade check: a real id whose rule text matches the KB/SOP, and a quote from the reply, is verified', () => {
  const e = verifyError({ type: 'wrong_fix', quote: 'reinstall GlobalProtect', source: 'KB-1: Versions 6.1 and above must not be reinstalled as a first step' }, { docs: DOCS, reply: REPLY });
  assert.equal(e.verified, true);
  assert.equal(e.source, 'KB-1: Versions 6.1 and above must not be reinstalled as a first step');
  // whitespace, case and curly quotes do not matter
  const e2 = verifyError({ type: 'wrong_fix', quote: '  PLEASE   uninstall and reinstall globalprotect ', source: 'kb-1 — versions 6.1 and ABOVE must not be reinstalled' }, { docs: DOCS, reply: REPLY });
  assert.equal(e2.verified, true);
});

test('grade check: an invented id, a wrong rule or an invented quote is dropped, the error type stays', () => {
  const fakeId = verifyError({ type: 'wrong_fix', quote: 'reinstall GlobalProtect', source: 'KB-99: never reinstall' }, { docs: DOCS, reply: REPLY });
  assert.equal(fakeId.type, 'wrong_fix');
  assert.equal(fakeId.source, '');
  assert.equal(fakeId.verified, false);
  assert.equal(fakeId.quoteVerified, true);
  const wrongRule = verifyError({ type: 'wrong_fix', quote: 'reinstall GlobalProtect', source: 'SOP-3: refunds above 500 dollars need finance approval from the CFO' }, { docs: DOCS, reply: REPLY });
  assert.equal(wrongRule.source, '');
  const idOnlyNoRule = verifyError({ type: 'wrong_fix', quote: 'reinstall', source: 'KB-1' }, { docs: DOCS, reply: REPLY });
  assert.equal(idOnlyNoRule.sourceVerified, true, 'an id alone names a real document');
  const madeUpQuote = verifyError({ type: 'tone', quote: 'you should have read the manual', source: 'SOP-5: No blame, sarcasm or judgement about what the user did.' }, { docs: DOCS, reply: REPLY });
  assert.equal(madeUpQuote.quote, '');
  assert.equal(madeUpQuote.sourceVerified, true);
  assert.equal(madeUpQuote.verified, false);
});

test('grade check: asked_known_info may quote the customer, and KB-1 does not match inside KB-10', () => {
  const e = verifyError({ type: 'asked_known_info', quote: 'Gateway not responding', source: 'SOP-5: Do not make the user repeat information' }, { docs: DOCS, reply: 'What error do you see?', customerText: 'GlobalProtect says "Gateway not responding" and spins.' });
  assert.equal(e.verified, true);
  const ten = verifyError({ type: 'wrong_fix', quote: 'admin', source: 'KB-10: Standard users do not have local administrator rights' }, { docs: [IT.kb[0]], reply: 'I will give you admin' });
  assert.equal(ten.source, '', 'KB-10 is not KB-1');
  assert.ok(tokenOverlap('must not be reinstalled', 'Versions must not be reinstalled as a first step') >= 0.6);
  assert.equal(fuzzyContains('hello there', ''), false);
});

test('PII regexes: Luhn card numbers, IBAN, SSN, IPv6 and MAC; no false hits on times and versions', () => {
  assert.equal(luhn('4111111111111111'), true);
  assert.equal(luhn('4111111111111112'), false);
  assert.equal(ibanOk('GB82 WEST 1234 5698 7654 32'), true);
  assert.equal(ibanOk('GB82 WEST 1234 5698 7654 33'), false);
  const text = 'Card 4111 1111 1111 1111, not 1234 5678 9012 3456. IBAN GB82 WEST 1234 5698 7654 32. SSN 123-45-6789. '
    + 'IPv6 2001:db8:85a3::8a2e:370:7334 and fe80:0:0:0:202:b3ff:fe1e:8329, MAC 00:1A:2B:3C:4D:5E. Call at 10:30:00, version 6.1.3.';
  const f = regexFinds(text);
  const of = (type) => f.filter((x) => x.type === type).map((x) => x.value);
  assert.deepEqual(of('card'), ['4111 1111 1111 1111']);
  assert.deepEqual(of('iban'), ['GB82 WEST 1234 5698 7654 32']);
  assert.deepEqual(of('ssn'), ['123-45-6789']);
  assert.deepEqual(of('ipv6').sort(), ['2001:db8:85a3::8a2e:370:7334', 'fe80:0:0:0:202:b3ff:fe1e:8329'].sort());
  assert.deepEqual(of('mac'), ['00:1A:2B:3C:4D:5E']);
  assert.ok(!f.some((x) => x.value.includes('10:30')), 'a time is not an address');
  assert.ok(!f.some((x) => x.value === '1234 5678 9012 3456'), 'a number that fails Luhn is not a card');
});

test('cleanTicket: sensitive numbers are reported, a failed model pass throws, "Last, First" names split, KB never saves a name', async () => {
  const t = { key: 'X-2', summary: 'Refund', resolution: 'Done', customer: { name: 'Fitzgerald, Siobhan' },
    thread: [{ from: 'customer', author: 'Fitzgerald, Siobhan', body: 'Card 4111 1111 1111 1111 was charged twice. Will Hartley approved it. Siobhan' }] };
  const llm = fakeLlm({ pii: () => JSON.stringify({ items: [{ value: 'Will Hartley', type: 'person' }] }) });
  const r = await cleanTicket(t, llm, { shared: 'SOP-9: Will Hartley owns refunds.' });
  assert.deepEqual(r.sensitive, ['card']);
  const all = JSON.stringify(r.ticket);
  for (const gone of ['4111 1111', 'Siobhan', 'Fitzgerald', 'Hartley']) assert.ok(!all.includes(gone), gone);
  await assert.rejects(cleanTicket(t, fakeLlm({ pii: () => { throw new Error('model down'); } })), /Personal data check failed/);
  const map = buildMap([{ value: 'Fitzgerald, Siobhan', type: 'person' }]);
  assert.ok(map.has('Siobhan') && map.has('Fitzgerald'));
});

test('models: setting first, then the preferred list from list(), then the fallback; failures are not cached long', async () => {
  assert.deepEqual(pickModels({ model: 'claude-opus-5', fastModel: '' }, ['claude-haiku-5-5']), { strong: 'claude-opus-5', fast: 'claude-opus-5' });
  assert.deepEqual(pickModels({ model: 'claude-opus-5', fastModel: 'claude-haiku-5-5' }, null), { strong: 'claude-opus-5', fast: 'claude-haiku-5-5' }, 'an explicit fast model id is an opt-in');
  assert.deepEqual(pickModels({}, ['claude-sonnet-4-6', 'claude-sonnet-5-5', 'claude-haiku-5-5']), { strong: 'claude-sonnet-5-5', fast: 'claude-sonnet-5-5' }, 'default: the evaluated strong model for the fast path too');
  assert.deepEqual(pickModels({ fastChecks: true }, ['claude-sonnet-5-5', 'claude-haiku-5-5']), { strong: 'claude-sonnet-5-5', fast: 'claude-haiku-5-5' }, 'opt in to a fast model');
  assert.deepEqual(pickModels({ fastChecks: true }, null), { strong: FALLBACK_MODEL, fast: FALLBACK_MODEL });
  assert.deepEqual(pickModels({}, null), { strong: FALLBACK_MODEL, fast: FALLBACK_MODEL }, 'no list: no guessed ids');
  let t = 0, calls = 0, fail = true;
  const lister = modelLister(async () => { calls++; if (fail) throw new Error('down'); return { models: [{ model: 'claude-sonnet-5-5', status: 'active' }, { model: 'claude-sonnet-4-5-20250929', status: 'deprecated' }] }; }, { now: () => t });
  assert.equal(await lister(), null);
  fail = false;
  assert.equal(await lister(), null, 'failure cached for a short while');
  t += 31_000;
  assert.deepEqual(await lister(), ['claude-sonnet-5-5'], 'deprecated models left out');
  t += 60_000;
  await lister();
  assert.equal(calls, 2, 'success cached');
});

const res = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body, text: async () => JSON.stringify(body) });

test('lead check: installer, group, admin as app, admin as user; an error-caused "no" is not cached and says why', async () => {
  const settings = makeSettings(memoryKv());
  let mode = 'down';
  const jiraApp = async (path, opts) => {
    if (mode === 'down') throw new Error('network');
    if (path.startsWith('/rest/api/3/user/groups')) return res(200, [{ name: 'jira-users' }]);
    if (path === '/rest/api/3/permissions/check') return res(200, { globalPermissions: JSON.parse(opts.body).accountId === 'admin-1' ? ['ADMINISTER'] : [] });
    return res(404, {});
  };
  const users = makeUsers(settings, { userContext: false, jiraApp, jiraUser: null });
  assert.equal(await users.isLead('admin-1'), false);
  assert.match(await users.leadReason('admin-1'), /could not check your Jira permissions/);
  mode = 'up';
  assert.equal(await users.isLead('admin-1'), true, 'the earlier error answer was not cached');
  assert.equal(await users.isLead('agent-1'), false);
  assert.match(await users.leadReason('agent-1'), /Leads are Jira admins/);
  await settings.setInstaller('installer-1');
  assert.equal(await makeUsers(settings, { userContext: false, jiraApp }).isLead('installer-1'), true);
  // app check refused (403) but the user's own mypermissions says admin
  const users2 = makeUsers(settings, {
    userContext: true,
    jiraApp: async (path) => (path.startsWith('/rest/api/3/user/groups') ? res(200, []) : res(403, {})),
    jiraUser: async () => res(200, { permissions: { ADMINISTER: { havePermission: true } } }),
  });
  assert.equal(await users2.isLead('admin-2'), true);
});

test('settings: daily model cap defaults to 400; fastChecks is an opt-in boolean', async () => {
  const { makeSettings, memoryKv, DEFAULTS } = await import('../../src/store/settings.js');
  assert.equal(DEFAULTS.llmDailyCap, 400);
  const st = makeSettings(memoryKv());
  assert.equal((await st.get()).fastChecks, false);
  assert.equal((await st.save({ fastChecks: 'true' })).fastChecks, true);
  assert.equal((await st.save({ fastChecks: 'yes' })).fastChecks, false);
});
