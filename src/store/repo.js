// Data access. Every function takes the driver from db.js, so tests run the same SQL on node:sqlite.
import { MIGRATIONS } from './db.js';

const J = (v) => (v == null ? null : JSON.stringify(v));
const P = (s, d = null) => { if (s == null) return d; try { return JSON.parse(s); } catch { return d; } };
/** LIMIT and OFFSET are inlined, never bound: TiDB rejects a bound LIMIT parameter in binary prepared statements ("Incorrect arguments to LIMIT"). Only integers get in. */
export const sqlInt = (v, def, max = 10000) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) && n >= 1 ? Math.min(n, max) : def; };
export const newId = (p) => `${p}_${globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;

export function makeRepo(d, now = () => Date.now()) {
  const one = async (q, p) => (await d.query(q, p))[0] || null;
  /** Multi-row INSERT in chunks (one SQL call per chunk). rows: arrays of values in cols order. */
  const bulkInsert = async (table, cols, rows, chunk = 100) => {
    const row = `(${cols.map(() => '?').join(',')})`;
    for (let i = 0; i < rows.length; i += chunk) {
      const part = rows.slice(i, i + chunk);
      await d.exec(`INSERT INTO ${table} (${cols.join(', ')}) VALUES ${part.map(() => row).join(',')}`, part.flat());
    }
  };
  const track = (r) => r && ({ id: r.id, name: r.name, source: r.source, projectKey: r.project_key, jql: r.jql, settings: P(r.settings_json, {}), sop: P(r.sop_json, []), kb: P(r.kb_json, []), status: r.status, createdBy: r.created_by, createdAt: Number(r.created_at) });
  const kase = (r, full = true) => r && ({ trackId: r.track_id, caseNo: r.case_no == null ? null : Number(r.case_no), key: r.ticket_key, requestType: r.request_type, summary: r.summary, status: r.status, score: r.score, error: r.error, createdAt: Number(r.created_at), ...(full ? P(r.case_json, {}) : {}), id: r.id });
  const run = (r) => r && ({ id: r.id, caseId: r.case_id, trackId: r.track_id, accountId: r.account_id, kind: r.kind, status: r.status, state: P(r.state_json, { given: [], turns: [], replies: [] }), usage: P(r.usage_json, { calls: 0, input: 0, output: 0 }), startedAt: Number(r.started_at), endedAt: r.ended_at == null ? null : Number(r.ended_at), attempt: r.attempt == null ? null : Number(r.attempt) });
  const turn = (r) => r && ({ id: r.id, runId: r.run_id, n: r.n, accountId: r.account_id, requestType: r.request_type, trainee: r.trainee_msg, reply: r.customer_reply, released: P(r.released_json, []), kind: r.kind, verdict: r.verdict, grade: P(r.grade_json, null), mark: r.mark, status: r.status, error: r.error, createdAt: Number(r.created_at), claimedAt: r.claimed_at == null ? null : Number(r.claimed_at),
    override: r.override_by == null ? null : { note: r.override_note || '', by: r.override_by } });
  const CASE_COLS = 'id, track_id, ticket_key, request_type, summary, status, score, error, created_at, case_no';
  // turns always come with their lead override (if any), so stats and views can leave overridden grades out
  const TURN_SQL = 'SELECT t.*, o.note AS override_note, o.lead_id AS override_by FROM turns t LEFT JOIN overrides o ON o.turn_id = t.id';

  return {
    migrate: () => d.migrate(MIGRATIONS),

    // tracks
    async createTrack({ name, source, projectKey = null, jql = null, settings = {}, sop = [], kb = [], createdBy }) {
      const id = newId('trk');
      await d.exec('INSERT INTO tracks (id, name, source, project_key, jql, settings_json, sop_json, kb_json, status, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [id, String(name || '').slice(0, 200), source, projectKey, jql, J(settings), J(sop), J(kb), 'building', createdBy, now()]);
      return id;
    },
    getTrack: async (id) => track(await one('SELECT * FROM tracks WHERE id = ?', [id])),
    /** Track metadata only: sop and kb come back empty (they are big). Use getTrack for the documents. */
    listTracks: async () => (await d.query('SELECT id, name, source, project_key, jql, settings_json, status, created_by, created_at FROM tracks ORDER BY created_at DESC, id')).map(track),
    setTrackStatus: (id, status) => d.exec('UPDATE tracks SET status = ? WHERE id = ?', [status, id]),
    setTrackContent: (id, { sop, kb }) => d.exec('UPDATE tracks SET sop_json = ?, kb_json = ? WHERE id = ?', [J(sop), J(kb), id]),
    async deleteTrack(id) {
      const runs = await d.query('SELECT id FROM runs WHERE track_id = ?', [id]);
      for (const r of runs) { await d.exec('DELETE FROM overrides WHERE turn_id IN (SELECT id FROM turns WHERE run_id = ?)', [r.id]); await d.exec('DELETE FROM turns WHERE run_id = ?', [r.id]); }
      await d.exec('DELETE FROM debrief_views WHERE case_id IN (SELECT id FROM cases WHERE track_id = ?)', [id]);
      for (const q of ['DELETE FROM runs WHERE track_id = ?', 'DELETE FROM cases WHERE track_id = ?', 'DELETE FROM assignments WHERE track_id = ?', 'DELETE FROM readiness WHERE track_id = ?', 'DELETE FROM tracks WHERE id = ?']) await d.exec(q, [id]);
    },

    // cases
    async addCase({ trackId, key, requestType, summary }) {
      const id = newId('cas');
      const n = Number((await one('SELECT COUNT(*) AS n FROM cases WHERE track_id = ?', [trackId]))?.n || 0) + 1;
      await d.exec('INSERT INTO cases (id, track_id, ticket_key, request_type, summary, status, created_at, case_no) VALUES (?,?,?,?,?,?,?,?)', [id, trackId, key, requestType, summary, 'queued', now(), n]);
      return id;
    },
    saveCase: (id, pc, status = 'ready') => d.exec('UPDATE cases SET case_json = ?, status = ?, score = ?, request_type = ?, summary = ?, error = NULL WHERE id = ?',
      [J(pc), status, pc.value?.score ?? null, pc.requestType, String(pc.summary || '').slice(0, 500), id]),
    failCase: (id, error) => d.exec('UPDATE cases SET status = ?, error = ? WHERE id = ?', ['failed', String(error).slice(0, 2000), id]),
    setCaseStatus: (id, status) => d.exec('UPDATE cases SET status = ? WHERE id = ?', [status, id]),
    getCase: async (id) => kase(await one('SELECT * FROM cases WHERE id = ?', [id])),
    /** Cases by id (metadata only unless full), in one query. */
    async casesByIds(ids, { full = false } = {}) {
      const list = [...new Set(ids || [])];
      if (!list.length) return [];
      return (await d.query(`SELECT ${CASE_COLS}${full ? ', case_json' : ''} FROM cases WHERE id IN (${list.map(() => '?').join(',')})`, list)).map((r) => kase(r, full));
    },
    /** Cases of several tracks (metadata only unless full), in one query, in track order then case order. */
    async casesForTracks(trackIds, { full = false } = {}) {
      const list = [...new Set(trackIds || [])];
      if (!list.length) return [];
      return (await d.query(`SELECT ${CASE_COLS}${full ? ', case_json' : ''} FROM cases WHERE track_id IN (${list.map(() => '?').join(',')}) ORDER BY created_at, case_no, id`, list)).map((r) => kase(r, full));
    },
    listCases: async (trackId, { full = false } = {}) => (await d.query(`SELECT ${CASE_COLS}${full ? ', case_json' : ''} FROM cases WHERE track_id = ? ORDER BY created_at, case_no, id`, [trackId])).map((r) => kase(r, full)),

    // assignments
    async assign(trackId, accountId, by) {
      await d.exec('DELETE FROM assignments WHERE track_id = ? AND account_id = ?', [trackId, accountId]);
      await d.exec('INSERT INTO assignments (track_id, account_id, assigned_by, assigned_at) VALUES (?,?,?,?)', [trackId, accountId, by, now()]);
    },
    unassign: (trackId, accountId) => d.exec('DELETE FROM assignments WHERE track_id = ? AND account_id = ?', [trackId, accountId]),
    trackAssignees: async (trackId) => (await d.query('SELECT account_id FROM assignments WHERE track_id = ?', [trackId])).map((r) => r.account_id),
    myTracks: async (accountId) => (await d.query('SELECT track_id FROM assignments WHERE account_id = ?', [accountId])).map((r) => r.track_id),
    allAssignments: async () => (await d.query('SELECT track_id, account_id FROM assignments')).map((r) => ({ trackId: r.track_id, accountId: r.account_id })),

    // runs
    async createRun({ caseId, trackId, accountId, kind = 'practice' }) {
      const id = newId('run');
      const attempt = Number((await one('SELECT COUNT(*) AS n FROM runs WHERE account_id = ? AND case_id = ? AND kind = ?', [accountId, caseId, kind]))?.n || 0) + 1;
      await d.exec('INSERT INTO runs (id, case_id, track_id, account_id, kind, status, state_json, usage_json, started_at, attempt) VALUES (?,?,?,?,?,?,?,?,?,?)',
        [id, caseId, trackId, accountId, kind, 'active', J({ given: [], turns: [], replies: [] }), J({ calls: 0, input: 0, output: 0 }), now(), attempt]);
      return id;
    },
    /** Insert a finished run as is (sample team data). */
    async insertRun({ caseId, trackId, accountId, status, state, startedAt, endedAt, attempt = 1 }) {
      const id = newId('run');
      await d.exec('INSERT INTO runs (id, case_id, track_id, account_id, kind, status, state_json, usage_json, started_at, ended_at, attempt) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
        [id, caseId, trackId, accountId, 'practice', status, J(state), J({ calls: 0, input: 0, output: 0 }), startedAt, endedAt, attempt]);
      return id;
    },
    deleteRun: async (id) => { await d.exec('DELETE FROM turns WHERE run_id = ?', [id]); await d.exec('DELETE FROM runs WHERE id = ?', [id]); },
    getRun: async (id) => run(await one('SELECT * FROM runs WHERE id = ?', [id])),
    saveRunState: (id, state, usage) => d.exec('UPDATE runs SET state_json = ?, usage_json = ? WHERE id = ?', [J(state), J(usage), id]),
    endRun: (id, status) => d.exec('UPDATE runs SET status = ?, ended_at = ? WHERE id = ?', [status, now(), id]),
    runsFor: async (accountId, kind = 'practice') => (await d.query('SELECT * FROM runs WHERE account_id = ? AND kind = ? ORDER BY started_at DESC, id', [accountId, kind])).map(run),
    /** Practice runs of several accounts in one query: Map accountId -> runs, newest first. */
    async runsForAccounts(accountIds, kind = 'practice') {
      const list = [...new Set(accountIds || [])];
      const out = new Map(list.map((a) => [a, []]));
      if (!list.length) return out;
      for (const r of (await d.query(`SELECT * FROM runs WHERE kind = ? AND account_id IN (${list.map(() => '?').join(',')}) ORDER BY started_at DESC, id`, [kind, ...list])).map(run)) out.get(r.accountId).push(r);
      return out;
    },
    allRuns: async (kind = 'practice') => (await d.query('SELECT * FROM runs WHERE kind = ? ORDER BY started_at DESC, id', [kind])).map(run),

    // turns
    async addTurn({ runId, n, accountId, requestType, trainee }) {
      const id = newId('trn');
      await d.exec('INSERT INTO turns (id, run_id, n, account_id, request_type, trainee_msg, status, created_at) VALUES (?,?,?,?,?,?,?,?)', [id, runId, n, accountId, requestType, trainee, 'pending', now()]);
      return id;
    },
    finishTurn: (id, { reply, released, kind, verdict, grade, mark }) => d.exec('UPDATE turns SET customer_reply = ?, released_json = ?, kind = ?, verdict = ?, grade_json = ?, mark = ?, status = ? WHERE id = ?',
      [reply, J(released), kind, verdict, J(grade), mark, 'done', id]),
    // two-step finish: the customer reply is shown first ('replied'), the grade lands a moment later ('done')
    saveReply: (id, { reply, released, kind, verdict }) => d.exec('UPDATE turns SET customer_reply = ?, released_json = ?, kind = ?, verdict = ?, status = ? WHERE id = ?',
      [reply, J(released), kind, verdict, 'replied', id]),
    saveGrade: (id, { grade, mark }) => d.exec('UPDATE turns SET grade_json = ?, mark = ?, status = ? WHERE id = ?', [J(grade), mark, 'done', id]),
    /**
     * Claim-guarded writes for workers: one conditional UPDATE (the worker must still hold the claim and the turn must
     * still be in the expected status), then a re-read. True only when this worker's write landed. A worker that lost
     * its claim (an inline worker past its timeout) can no longer overwrite the queue worker's answer.
     */
    async saveReplyIfClaimed(id, claim, { reply, released, kind, verdict }) {
      await d.exec('UPDATE turns SET customer_reply = ?, released_json = ?, kind = ?, verdict = ?, status = ? WHERE id = ? AND status = ? AND claimed_at = ?',
        [reply, J(released), kind, verdict, 'replied', id, 'pending', claim]);
      const r = await one('SELECT status, claimed_at FROM turns WHERE id = ?', [id]);
      return r != null && r.status === 'replied' && Number(r.claimed_at) === Number(claim);
    },
    async saveGradeIfClaimed(id, claim, { grade, mark }) {
      await d.exec('UPDATE turns SET grade_json = ?, mark = ?, status = ? WHERE id = ? AND status = ? AND claimed_at = ?', [J(grade), mark, 'done', id, 'replied', claim]);
      const r = await one('SELECT status, claimed_at FROM turns WHERE id = ?', [id]);
      return r != null && r.status === 'done' && Number(r.claimed_at) === Number(claim);
    },
    failTurnIfClaimed: (id, claim, error) => d.exec('UPDATE turns SET status = ?, error = ? WHERE id = ? AND status = ? AND claimed_at = ?', ['failed', String(error).slice(0, 2000), id, 'pending', claim]),
    /**
     * Claim a turn for one worker: a conditional UPDATE (atomic on TiDB and sqlite), then a re-read. True only for the
     * worker whose token is stored. token: a number unique per worker (see service newClaim).
     */
    async claimTurn(id, token) {
      await d.exec('UPDATE turns SET claimed_at = ? WHERE id = ? AND claimed_at IS NULL', [token, id]);
      const r = await one('SELECT claimed_at FROM turns WHERE id = ?', [id]);
      return r != null && r.claimed_at != null && Number(r.claimed_at) === Number(token);
    },
    /** Give a claim back (an inline worker that ran out of time), so the queue can take the turn. Only the holder can. */
    releaseTurn: (id, token) => d.exec('UPDATE turns SET claimed_at = NULL WHERE id = ? AND claimed_at = ?', [id, token]),
    deleteTurn: (id) => d.exec('DELETE FROM turns WHERE id = ?', [id]),
    failTurn: (id, error) => d.exec('UPDATE turns SET status = ?, error = ? WHERE id = ?', ['failed', String(error).slice(0, 2000), id]),
    /** Insert a graded turn as is (sample team data). */
    async insertTurn({ runId, n, accountId, requestType, trainee, reply, released = [], kind, verdict, grade, mark, createdAt }) {
      const id = newId('trn');
      await d.exec('INSERT INTO turns (id, run_id, n, account_id, request_type, trainee_msg, customer_reply, released_json, kind, verdict, grade_json, mark, status, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        [id, runId, n, accountId, requestType, trainee, reply, J(released), kind, verdict, J(grade), mark, 'done', createdAt]);
      return id;
    },
    /** Last turn time per run: Map runId -> ms (runs with no turn are left out). */
    async lastTurnAt(runIds) {
      const list = [...new Set(runIds || [])];
      if (!list.length) return new Map();
      return new Map((await d.query(`SELECT run_id, MAX(created_at) AS at FROM turns WHERE run_id IN (${list.map(() => '?').join(',')}) GROUP BY run_id`, list)).map((r) => [r.run_id, Number(r.at)]));
    },
    getTurn: async (id) => turn(await one(`${TURN_SQL} WHERE t.id = ?`, [id])),
    turnsForRun: async (runId) => (await d.query(`${TURN_SQL} WHERE t.run_id = ? ORDER BY t.n, t.created_at, t.id`, [runId])).map(turn),
    gradedTurns: async (accountId, limit = 200) => (await d.query(`${TURN_SQL} JOIN runs r ON r.id = t.run_id WHERE t.account_id = ? AND t.status = 'done' AND r.kind = 'practice' ORDER BY t.created_at DESC, t.id LIMIT ${sqlInt(limit, 200)}`, [accountId])).map(turn),

    // lead actions
    async overrideGrade(turnId, leadId, note) {
      await d.exec('DELETE FROM overrides WHERE turn_id = ?', [turnId]);
      await d.exec('INSERT INTO overrides (turn_id, lead_id, note, created_at) VALUES (?,?,?,?)', [turnId, leadId, note || '', now()]);
    },
    clearOverride: (turnId) => d.exec('DELETE FROM overrides WHERE turn_id = ?', [turnId]),
    overriddenTurnIds: async () => new Set((await d.query('SELECT turn_id FROM overrides')).map((r) => r.turn_id)),
    overrideCount: async () => Number((await one('SELECT COUNT(*) AS n FROM overrides'))?.n || 0),
    async confirmReady(accountId, trackId, by) {
      await d.exec('DELETE FROM readiness WHERE account_id = ? AND track_id = ?', [accountId, trackId]);
      await d.exec('INSERT INTO readiness (account_id, track_id, confirmed_by, confirmed_at) VALUES (?,?,?,?)', [accountId, trackId, by, now()]);
    },
    readyMarks: async () => (await d.query('SELECT * FROM readiness')).map((r) => ({ accountId: r.account_id, trackId: r.track_id, confirmedBy: r.confirmed_by, confirmedAt: Number(r.confirmed_at) })),

    // debrief views: the first time a trainee saw the real ticket of a case
    async markDebriefSeen(accountId, caseId, at = now()) {
      if (await one('SELECT seen_at FROM debrief_views WHERE account_id = ? AND case_id = ?', [accountId, caseId])) return;
      try { await d.exec('INSERT INTO debrief_views (account_id, case_id, seen_at) VALUES (?,?,?)', [accountId, caseId, at]); } catch { /* a parallel call won */ }
    },
    /** Debrief views of several accounts: Map accountId -> Map caseId -> seenAt. */
    async debriefViewsFor(accountIds) {
      const list = [...new Set(accountIds || [])];
      const out = new Map(list.map((a) => [a, new Map()]));
      if (!list.length) return out;
      for (const r of await d.query(`SELECT account_id, case_id, seen_at FROM debrief_views WHERE account_id IN (${list.map(() => '?').join(',')})`, list)) out.get(r.account_id).set(r.case_id, Number(r.seen_at));
      return out;
    },
    debriefViews: async (accountId) => new Map((await d.query('SELECT case_id, seen_at FROM debrief_views WHERE account_id = ?', [accountId])).map((r) => [r.case_id, Number(r.seen_at)])),

    // per-site daily model call counter. UPDATE ... SET calls = calls + ? is atomic on MySQL/TiDB and sqlite.
    async bumpLlmCalls(day, n = 1) {
      await d.exec('UPDATE llm_usage SET calls = calls + ? WHERE day = ?', [n, day]);
      let row = await one('SELECT calls FROM llm_usage WHERE day = ?', [day]);
      if (!row) {
        try { await d.exec('INSERT INTO llm_usage (day, calls) VALUES (?,?)', [day, n]); } catch { await d.exec('UPDATE llm_usage SET calls = calls + ? WHERE day = ?', [n, day]); }
        row = await one('SELECT calls FROM llm_usage WHERE day = ?', [day]);
      }
      return Number(row?.calls || 0);
    },
    llmCalls: async (day) => Number((await one('SELECT calls FROM llm_usage WHERE day = ?', [day]))?.calls || 0),

    // sample team: every row of accounts whose id starts with the prefix (assignments, runs, turns, overrides, readiness).
    // Set-based: a fixed number of SQL calls however many runs there are.
    async deleteAccountsWithPrefix(prefix) {
      const like = `${prefix}%`;
      const n = Number((await one('SELECT COUNT(*) AS n FROM runs WHERE account_id LIKE ?', [like]))?.n || 0);
      await d.exec('DELETE FROM overrides WHERE turn_id IN (SELECT id FROM turns WHERE account_id LIKE ?)', [like]);
      await d.exec('DELETE FROM turns WHERE account_id LIKE ?', [like]);
      for (const q of ['DELETE FROM runs WHERE account_id LIKE ?', 'DELETE FROM assignments WHERE account_id LIKE ?', 'DELETE FROM readiness WHERE account_id LIKE ?', 'DELETE FROM debrief_views WHERE account_id LIKE ?']) await d.exec(q, [like]);
      return n;
    },
    /**
     * Sample team rows in a few multi-row INSERTs. Ids are made here; turns name their run by index (runIndex).
     * {assignments: [{trackId, accountId, by}], runs: [{caseId, trackId, accountId, status, state, startedAt, endedAt, attempt}],
     *  turns: [{runIndex, n, accountId, requestType, trainee, reply, released, kind, verdict, grade, mark, createdAt}],
     *  debriefViews: [{accountId, caseId, at}], readiness: [{accountId, trackId, by}]}. Returns the run ids.
     */
    async insertSampleRows({ assignments = [], runs = [], turns = [], debriefViews = [], readiness = [] }) {
      const at = now();
      const runIds = runs.map(() => newId('run'));
      await bulkInsert('assignments', ['track_id', 'account_id', 'assigned_by', 'assigned_at'], assignments.map((a) => [a.trackId, a.accountId, a.by, at]));
      await bulkInsert('runs', ['id', 'case_id', 'track_id', 'account_id', 'kind', 'status', 'state_json', 'usage_json', 'started_at', 'ended_at', 'attempt'],
        runs.map((r, i) => [runIds[i], r.caseId, r.trackId, r.accountId, 'practice', r.status, J(r.state), J({ calls: 0, input: 0, output: 0 }), r.startedAt, r.endedAt, r.attempt ?? 1]));
      await bulkInsert('turns', ['id', 'run_id', 'n', 'account_id', 'request_type', 'trainee_msg', 'customer_reply', 'released_json', 'kind', 'verdict', 'grade_json', 'mark', 'status', 'created_at'],
        turns.map((t) => [newId('trn'), runIds[t.runIndex], t.n, t.accountId, t.requestType, t.trainee, t.reply, J(t.released || []), t.kind, t.verdict, J(t.grade), t.mark, 'done', t.createdAt]));
      await bulkInsert('debrief_views', ['account_id', 'case_id', 'seen_at'], debriefViews.map((v) => [v.accountId, v.caseId, v.at]));
      await bulkInsert('readiness', ['account_id', 'track_id', 'confirmed_by', 'confirmed_at'], readiness.map((r) => [r.accountId, r.trackId, r.by, at]));
      return runIds;
    },
    accountsWithPrefix: async (prefix) => (await d.query('SELECT DISTINCT account_id FROM assignments WHERE account_id LIKE ?', [`${prefix}%`])).map((r) => r.account_id),

    // retention
    async deleteRunsBefore(cutoff) {
      const old = await d.query('SELECT id FROM runs WHERE started_at < ?', [cutoff]);
      for (const r of old) { await d.exec('DELETE FROM turns WHERE run_id = ?', [r.id]); await d.exec('DELETE FROM runs WHERE id = ?', [r.id]); }
      return old.length;
    },
    /** Rows left behind by deleted runs, turns or tracks. */
    async deleteOrphans(cutoffDay) {
      await d.exec('DELETE FROM overrides WHERE turn_id NOT IN (SELECT id FROM turns)');
      await d.exec('DELETE FROM readiness WHERE track_id NOT IN (SELECT id FROM tracks)');
      await d.exec('DELETE FROM debrief_views WHERE case_id NOT IN (SELECT id FROM cases)');
      if (cutoffDay) await d.exec('DELETE FROM llm_usage WHERE day < ?', [cutoffDay]);
    },
  };
}
