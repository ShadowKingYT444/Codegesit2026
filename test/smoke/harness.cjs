// Smoke test of the Forge bundle with a fake Forge runtime: SQL -> node:sqlite (with TiDB's LIMIT ? rule), KVS -> Map,
// LLM -> schema-shaped fake answers, queues -> in-process, Jira -> canned answers.
// Path: load bundle -> request before setup (setting_up, no DDL) -> install trigger -> migrate consumer -> context ->
// startDemo -> send -> turn consumer -> getTurn -> the 7 Rovo actions -> dashboard -> cleanup -> cold start (no DDL).
// Usage: node test/smoke/harness.cjs <bundle.cjs>
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const db = new DatabaseSync(':memory:');
const kv = new Map(), sec = new Map(), queue = [], log = [];
const resp = (status, body) => ({ ok: status < 300, status, statusText: String(status), headers: new Map([['content-type', 'application/json']]), json: async () => body, text: async () => (body === undefined ? '' : JSON.stringify(body)) });
const fake = (schema) => {
  if (!schema) return null;
  if (schema.enum) return schema.enum[0];
  switch (schema.type) {
    case 'object': { const o = {}; for (const [k, v] of Object.entries(schema.properties || {})) o[k] = fake(v); return o; }
    case 'array': return [];
    case 'string': return 'x';
    case 'number': case 'integer': return 1;
    case 'boolean': return false;
    default: return null;
  }
};
const adf = (text) => ({ type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] });

// TiDB dialect -> sqlite, and TiDB's rules that sqlite does not enforce
function toSqlite(q) {
  if (/\b(LIMIT|OFFSET)\s+\?/i.test(q)) throw new Error('Incorrect arguments to LIMIT (TiDB rejects a bound LIMIT in prepared statements)');
  const add = q.match(/^\s*ALTER TABLE (\w+) ADD COLUMN IF NOT EXISTS (\w+) (.+?);?\s*$/i);
  if (add) {
    const has = db.prepare(`PRAGMA table_info(${add[1]})`).all().some((c) => c.name === add[2]);
    return has ? 'SELECT 1' : `ALTER TABLE ${add[1]} ADD COLUMN ${add[2]} ${add[3]}`;
  }
  return q.replace(/AUTO_INCREMENT/g, '').replace(/LONGTEXT/g, 'TEXT');
}

global.__forge_runtime__ = { tracing: { traceId: 't', spanId: 's' }, proxy: { token: 'x' }, metrics: { counter: () => ({ incr() {} }), timing: () => ({ measure: () => ({ stop() {} }) }) } };
global.__forge_fetch__ = async (meta, path, init) => {
  const body = init?.body ? JSON.parse(init.body) : undefined;
  path = String(path);
  if (meta.type === 'sql') {
    const ddl = path.includes('ddl');
    log.push({ t: 'sql', ddl, q: body.query.slice(0, 80) });
    try {
      const st = db.prepare(toSqlite(body.query));
      const params = (body.params || []).map((v) => (v === undefined ? null : typeof v === 'boolean' ? Number(v) : v));
      if (/^\s*(SELECT|PRAGMA)/i.test(body.query)) return resp(200, { rows: st.all(...params) });
      st.run(...params);
      return resp(200, { rows: { affectedRows: 1 } });
    } catch (e) { return resp(400, { code: 'SQL_EXECUTION_ERROR', message: e.message }); }
  }
  if (meta.type === 'kvs') {
    const m = path.includes('/secret/') ? sec : kv;
    if (path.endsWith('/get')) return m.has(body.key) ? resp(200, { key: body.key, value: m.get(body.key) }) : resp(404, { code: 'KEY_NOT_FOUND', message: 'not found' });
    if (path.endsWith('/set')) { m.set(body.key, body.value); return resp(200, undefined); }
    if (path.endsWith('/delete')) { m.delete(body.key); return resp(204, undefined); }
    return resp(400, { code: 'UNSUPPORTED', message: path });
  }
  if (meta.type === 'llm') {
    log.push({ t: 'llm', path });
    if (!body?.messages) return resp(200, { models: [] });
    const tool = body.tools?.[0];
    return resp(200, { choices: [{ finish_reason: 'stop', message: { role: 'assistant', content: tool ? '' : 'Still not working, sorry.', tool_calls: tool ? [{ id: '1', type: 'function', index: 0, function: { name: 'answer', arguments: fake(tool.function.parameters) } }] : undefined } }], usage: { input_tokens: 10, output_tokens: 5 } });
  }
  log.push({ t: 'other', path });
  if (path.includes('/webhook/queue/publish')) { queue.push(body); return resp(201, {}); }
  if (path.includes('/rest/api/3/user/groups')) return resp(200, []);
  if (path.includes('/rest/api/3/permissions/check')) return resp(200, { globalPermissions: [] });
  if (path.includes('/rest/api/3/mypermissions')) return resp(200, { permissions: {} });
  if (path.includes('/rest/api/3/user/bulk')) return resp(200, { values: [] });
  if (path.includes('/rest/api/3/search/jql')) return resp(200, { issues: [{ key: 'ITSD-1', fields: { summary: 'VPN down' } }] });
  if (/\/rest\/api\/3\/issue\/ITSD-1\?/.test(path)) return resp(200, { key: 'ITSD-1', fields: { summary: 'VPN down', description: adf('The VPN says gateway not responding.'), reporter: { accountId: 'cust-1', displayName: 'Pat Doe' }, issuetype: { name: 'IT help' }, resolution: { name: 'Done' }, created: '2026-10-01T10:00:00.000+0000' } });
  if (path.includes('/rest/api/3/issue/ITSD-1/comment')) return resp(200, { startAt: 0, maxResults: 100, total: 1, comments: [{ body: adf('[resolution] Switched to the TCP gateway.'), jsdPublic: false, author: { accountId: 'agent-1', displayName: 'Sam' }, created: '2026-10-01T10:05:00.000+0000' }] });
  if (path.includes('/remotelink')) return resp(200, []);
  if (path.includes('/servicedeskapi/request/')) return resp(404, {});
  return resp(200, {});
};

// With LLM_PROVIDER set (gemini or groq), model calls leave through @forge/api fetch (the global fetch on Forge's
// Node runtime) to an OpenAI-compatible API. This fake answers like one and records each call.
const EXT = !!process.env.LLM_PROVIDER && process.env.LLM_PROVIDER !== 'forge';
global.fetch = async (url, init) => {
  log.push({ t: 'ext', url: String(url) });
  assert.match(String(url), /^https:\/\/(generativelanguage\.googleapis\.com|api\.groq\.com)\//, 'only the allowed hosts');
  assert.equal(init.headers.Authorization, `Bearer ${process.env.LLM_API_KEY}`);
  const body = JSON.parse(init.body);
  const tool = body.tools?.[0];
  return resp(200, { choices: [{ message: tool ? { role: 'assistant', content: null, tool_calls: [{ id: '1', type: 'function', function: { name: 'answer', arguments: JSON.stringify(fake(tool.function.parameters)) } }] } : { role: 'assistant', content: 'Still not working, sorry.' } }], usage: { prompt_tokens: 10, completion_tokens: 5 } });
};

const bundle = process.argv[2];
let m = require(bundle);
const ACC = 'u-lead';
const ddlCount = () => log.filter((l) => l.t === 'sql' && l.ddl).length;
const callR = (functionKey, payload = {}) => m.resolver({ call: { functionKey, payload }, context: { accountId: ACC } }, { principal: { accountId: ACC } });
const action = (name, payload = {}) => m[name]({ ...payload, context: { cloudId: 'c' } }, { principal: { accountId: ACC } });
const CONSUMERS = { 'case-builder': ['buildCase', 'build'], 'practice-turns': ['runTurn', 'turn'], 'schema-migrations': ['migrate', 'migrate'] };
async function drain() {
  const out = [];
  while (queue.length) {
    const job = queue.shift();
    const [fn, key] = CONSUMERS[job.queueName] || assert.fail(`unknown queue ${job.queueName}`);
    for (const ev of job.payload) out.push([job.queueName, await m[fn]({ call: { functionKey: key, payload: ev.body, jobId: job.jobId }, context: {} }, {})]);
  }
  return out;
}
const step = (name, v) => console.log(`ok  ${name}${v === undefined ? '' : `  ${JSON.stringify(v).slice(0, 160)}`}`);

(async () => {
  step('bundle loads', Object.keys(m).sort());

  const early = await callR('context');
  assert.equal(early.ok, false); assert.equal(early.error.code, 'setting_up');
  assert.equal(ddlCount(), 0, 'a request before setup runs no DDL');
  assert.equal(queue.filter((j) => j.queueName === 'schema-migrations').length, 1, 'the request queued one migration');
  step('request before setup -> setting_up, no DDL, migration queued', early.error);
  queue.length = 0;

  assert.deepEqual(await m.installed({ id: 'inst-1', installerAccountId: ACC, app: { id: 'a', version: '1.0.0' } }, {}), { ok: true });
  const mig = await drain();
  assert.equal(mig[0][1].migrated, true);
  const ddlAfterSetup = ddlCount();
  assert.ok(ddlAfterSetup <= 25, `setup used ${ddlAfterSetup} DDL calls (limit 25 per minute)`);
  step(`install trigger -> migrate consumer (${ddlAfterSetup} DDL calls)`, mig[0][1]);

  const ctx = await callR('context');
  assert.equal(ctx.ok, true, JSON.stringify(ctx)); assert.equal(ctx.data.isLead, true);
  step('context', { isLead: ctx.data.isLead });

  const demo = await callR('startDemo');
  assert.equal(demo.ok, true, JSON.stringify(demo));
  step('startDemo', demo.data);

  const sent = await callR('send', { runId: demo.data.runId, text: 'Which network are you on?' });
  assert.equal(sent.ok, true, JSON.stringify(sent));
  // the resolver runs the turn inline (up to 18 s); only a timed-out turn goes to the queue
  const turns = await drain();
  assert.equal(sent.data.timedOut, undefined, JSON.stringify(sent));
  assert.equal(turns.filter(([q]) => q === 'practice-turns').length, 0, 'inline turn: nothing queued');
  const got = await callR('getTurn', { turnId: sent.data.turnId });
  assert.equal(got.ok, true); assert.equal(got.data.turn.status, 'done'); assert.ok(got.data.turn.reply);
  step('send (inline) -> getTurn', { status: got.data.turn.status, reply: got.data.turn.reply });
  // the queue consumer still loads and skips a turn that is already answered (one worker per turn)
  const again = await m.runTurn({ call: { functionKey: 'turn', payload: { turnId: sent.data.turnId }, jobId: 'j-1' }, context: {} }, {});
  assert.equal(again.skipped, true, JSON.stringify(again));
  step('turn consumer skips an answered turn', again);

  const texts = {};
  texts.list = await action('listPracticeTickets');
  texts.start = await action('startPractice');
  texts.reply = await action('sendPracticeReply', { message: 'Can you try reconnecting?' });
  texts.weak = await action('weakSpots');
  texts.ready = await action('queueReadiness');
  texts.debrief = await action('practiceDebrief');
  texts.build = await action('buildTrack', { jql: 'project = ITSD AND resolution = Done', name: 'Smoke track' });
  for (const [k, v] of Object.entries(texts)) {
    assert.equal(typeof v, 'string', k);
    assert.doesNotMatch(v, /could not do that|could not tell who/i, `${k}: ${v}`);
  }
  assert.match(texts.reply, /^Customer: "/);
  assert.match(texts.build, /^Building track/);
  const built = await drain();
  assert.ok(built.every(([q, r]) => q === 'case-builder' && r.done), JSON.stringify(built));
  step('Rovo actions (7)', Object.fromEntries(Object.entries(texts).map(([k, v]) => [k, v.split('\n')[0].slice(0, 50)])));

  const set = await callR('getSettings');
  assert.equal(set.ok, true, JSON.stringify(set));
  assert.equal(set.data.modelProvider.provider, EXT ? process.env.LLM_PROVIDER : 'forge');
  assert.ok(!JSON.stringify(set.data).includes(process.env.LLM_API_KEY || '\u0000none'), 'the key never reaches the UI');
  const tm = await callR('testModel');
  assert.equal(tm.ok, true, JSON.stringify(tm)); assert.equal(tm.data.ok, true, JSON.stringify(tm));
  if (EXT) assert.equal(log.filter((l) => l.t === 'llm' && l.path !== undefined && !String(l.path).includes('list')).length, 0, 'no Forge LLM chat calls with an external provider');
  step('settings: model provider + test call', { provider: set.data.modelProvider.provider, models: set.data.modelsInUse, test: tm.data.sample });

  const dash = await callR('dashboard');
  assert.equal(dash.ok, true, JSON.stringify(dash));
  step('dashboard', dash.data.summary);
  step('cleanup', await m.cleanup({}, {}));

  const ddlBeforeCold = ddlCount();
  assert.equal(ddlBeforeCold, ddlAfterSetup, 'no DDL on any request or job after setup');
  delete require.cache[require.resolve(bundle)];
  m = require(bundle); // a cold start: new module state, same KVS and database
  assert.equal((await callR('home')).ok, true);
  assert.equal(ddlCount(), ddlBeforeCold, 'a cold start runs no DDL');
  step('cold start: schema version read from KVS, no DDL');

  console.log(`\nSMOKE PASS${EXT ? ` (LLM_PROVIDER=${process.env.LLM_PROVIDER})` : ''}  sql=${log.filter((l) => l.t === 'sql').length} ddl=${ddlCount()} llm=${log.filter((l) => l.t === 'llm').length} ext=${log.filter((l) => l.t === 'ext').length}`);
})().catch((e) => { console.error('\nSMOKE FAIL', e); process.exit(1); });
