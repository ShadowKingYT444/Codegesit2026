// Ride-Along actions as plain functions: (service, accountId, payload) -> text. Forge-free, so the tests run them.
// handlers/actions.js wraps them for Forge. They serve the Rovo coach agent and the MCP server (rovo:mcp).
import { ERROR_INFO } from './engine/grader.js';

/** The calling user from the platform context only (never the payload): principal.accountId, else accountId. */
export const callerOf = (context) => {
  const id = context?.principal?.accountId ?? context?.accountId;
  return typeof id === 'string' && id ? id : null;
};
/** Key names of the context (one level into objects), for a one-time log line. Never values. */
export const contextKeys = (context) => Object.entries(context || {})
  .map(([k, v]) => (v && typeof v === 'object' && !Array.isArray(v) ? `${k}{${Object.keys(v).join(',')}}` : k)).join(', ') || '(none)';

const pct = (x) => (x == null ? 'no data yet' : `${x}%`);

/** start-practice: pick the best next case for the caller (optionally for one request type) and open a run. */
const NO_TRACK = 'You have no practice track yet. Ask your team lead to assign one in Ride-Along.';
const noTrackText = (home) => (home.canStartDemo ? `${NO_TRACK} You can also try the IT desk demo: ask me to start practice, or open Ride-Along and choose the demo.` : NO_TRACK);

const runText = (run, why = '') => `Practice run ${run.id} ready: ${run.case.requestType}, "${run.case.summary}".${why}\n${run.case.customerName} (the customer) wrote: "${run.case.opening}"\nReply to the customer with send-practice-reply, or open Ride-Along in your service project. The run also waits there under "Continue".`;

export const startPractice = async (s, me, p) => {
  let home = await s.home(me);
  let cases = home.tracks.flatMap((t) => t.cases);
  const want = String(p.requestType || '').toLowerCase();
  let demoNote = '';
  if (!cases.length) {
    // a lead (or anyone, when the site allows the self-serve demo) gets the IT desk demo track instead of a dead end
    if (!home.isLead && !home.canStartDemo) return NO_TRACK;
    demoNote = ' (IT desk demo track: fictional tickets, set up just now.)';
    if (!want) {
      const demo = await s.startDemo(me);
      return runText(await s.runView(me, demo.runId), demoNote);
    }
    await s.startDemo(me, { start: false });
    home = await s.home(me);
    cases = home.tracks.flatMap((t) => t.cases);
  }
  let pick = home.picks.find((x) => !want || x.requestType.toLowerCase().includes(want));
  if (!pick) pick = cases.find((c) => !c.solved && (!want || c.requestType.toLowerCase().includes(want)));
  if (!pick) return `No unsolved practice ticket matches "${p.requestType}".`;
  const caseId = pick.caseId || pick.id;
  const run = await s.startRun(me, caseId);
  const why = pick.reasons?.length ? ` Picked because: ${pick.reasons.join('; ')}.` : '';
  return runText(run, why + demoNote);
};

/** weak-spots: error rates by type and request type for the caller, or for a trainee if the caller is a lead. */
export const weakSpots = async (s, me, p) => {
  const target = p.accountId || me;
  const st = await s.traineeStats(me, target);
  if (!st.weakSpots.turns) return 'No graded practice replies yet.';
  const types = Object.entries(st.weakSpots.byType).filter(([, v]) => v.errors).sort((a, b) => b[1].rate - a[1].rate)
    .map(([k, v]) => `${ERROR_INFO[k].label}: ${v.errors} of the last ${st.weakSpots.turns} replies`);
  const rts = Object.entries(st.weakSpots.byRequestType).sort((a, b) => b[1].rate - a[1].rate).map(([k, v]) => `${k}: errors in ${v.errors} of ${v.turns} replies`);
  return [
    `Solve rate ${pct(st.solveRate)}, clean replies ${pct(st.greenRate)}, average turns to solve ${st.turnsToSolve ?? 'n/a'}.`,
    types.length ? `Most common errors: ${types.join('; ')}.` : 'No errors in recent replies.',
    `By request type: ${rts.join('; ')}.`,
    st.picks.length ? `Suggested next tickets: ${st.picks.map((x) => `${x.key} (${x.reasons.join(', ') || x.requestType})`).join('; ')}.` : '',
  ].filter(Boolean).join('\n');
};

/** queue-readiness (leads): who looks ready for the live queue, per track. */
export const queueReadiness = async (s, me) => {
  const d = await s.dashboard(me);
  if (!d.trainees.length) return 'No trainees are assigned to a practice track yet.';
  return d.trainees.map((t) => {
    const tr = t.tracks.map((x) => `${x.name}: solved ${x.solved}/${x.total}, red replies ${Math.round(x.redRate * 100)}%${x.confirmed ? ', confirmed ready by a lead' : x.ready ? ', looks READY (needs lead confirmation)' : ', not ready yet'}`).join('; ');
    return `${t.name}: ${tr || 'no track'}.`;
  }).join('\n');
};

/** build-track (leads): build a practice track from a JQL filter of solved tickets. */
export const buildTrack = async (s, me, p) => {
  if (!p.jql) return 'Give me a JQL filter of solved tickets, for example: project = ITSD AND resolution = Done AND created > -180d';
  const r = await s.createTrack(me, { name: p.name || 'Practice track', source: 'jsm', jql: p.jql });
  return `Building track "${p.name || 'Practice track'}" from ${r.cases} tickets (${r.sops} SOP pages found). Cases appear in Ride-Along as they finish; preview them before assigning trainees.`;
};

const gradeText = (t) => {
  if (!t.grade) return 'Grade: not available for this reply.';
  const label = { green: 'good reply', amber: 'one minor issue', red: 'needs work' }[t.mark] || t.mark;
  // quote and source are checked against the reply and the KB/SOP text; an unverified one is left out, never invented
  const errs = (t.grade.errors || []).map((e) => `- ${ERROR_INFO[e.type]?.label || e.type}${e.quote ? `: you wrote "${e.quote}"` : ''}.${e.source ? ` Rule: ${e.source}` : ''}`);
  const over = t.overridden ? `A lead overrode this grade${t.overridden.note ? `: ${t.overridden.note}` : ''}.` : '';
  return [`Grade: ${label}.`, ...errs, t.grade.errors?.length ? '' : (t.grade.good || ''), over].filter(Boolean).join('\n');
};

/** list-practice-tickets: the caller's practice tickets, solved or not, and the suggested next ones. */
export const listPracticeTickets = async (s, me, p) => {
  const home = await s.home(me);
  if (!home.tracks.length) return noTrackText(home);
  const want = String(p.track || '').toLowerCase();
  const tracks = home.tracks.filter((t) => !want || t.name.toLowerCase().includes(want));
  if (!tracks.length) return `No practice track matches "${p.track}".`;
  const lines = tracks.map((t) => `${t.name}${t.assigned === false ? ' (not assigned to you; you can practise as a lead)' : ''}:\n${t.cases.map((c) => `- ${c.key} [${c.requestType}] ${c.summary}${c.solved ? ` (${c.result === 'held' ? 'held' : 'solved'})` : ''}`).join('\n')}`);
  const picks = home.picks.length ? `\nSuggested next: ${home.picks.map((x) => x.key).join(', ')}.` : '';
  return lines.join('\n') + picks;
};

/** More than one active run, no run id, and a request to end one: ask which (latest activity first), never guess. */
const whichRun = (runs, what) => `You have ${runs.length} active practice runs. Tell me which one to ${what} (give its run id):\n${runs.map((r) => `- ${r.id}: ${r.label}, "${r.summary}" (${r.turns} replies so far)`).join('\n')}`;

/** How long a Rovo or MCP reply waits for the customer before the queue takes over. Actions cannot set a longer
 * timeout (forge lint: only consumers and scheduled triggers can), so this stays under the 25 s limit. */
export const ACTION_INLINE_MS = 18 * 1000;

/** send-practice-reply: send the trainee's reply in their active practice run and return the customer's answer and the grade. */
export const sendPracticeReply = async (s, me, p) => {
  if (!String(p.message || '').trim()) return 'Give me the reply to send to the customer.';
  let run = p.runId ? await s.runView(me, p.runId) : null;
  let note = '';
  if (!run) {
    // no run id: the active run with the latest activity (last reply or start), and say so when there are others
    const active = await s.activeRuns(me);
    run = active[0] || null;
    if (active.length > 1) note = `\n(Sent in ${run.label}, run ${run.id}: your active run with the latest activity. You have ${active.length} active runs; give a run id to reply in another: ${active.slice(1).map((r) => `${r.id} (${r.label})`).join(', ')}.)`;
  }
  if (!run) return 'You have no active practice run. Start one with start-practice.';
  // waits up to ACTION_INLINE_MS (an action function has the 25 s limit); then the queue finishes the turn
  const { turnId, timedOut } = await s.send(me, run.id, p.message, { inline: { waitMs: ACTION_INLINE_MS } });
  const { turn, runStatus } = await s.getTurn(me, turnId);
  if (turn.status === 'failed') return 'The customer could not answer just now. Send the reply again.';
  if (timedOut && turn.status === 'pending') return `The customer is taking longer than usual to answer. The answer and its grade will appear in Ride-Along in a minute (the run waits under "Continue"). Wait for it before sending your next reply.${note}`;
  const OUTCOME_TEXT = {
    solved: '\nThe customer confirmed the fix worked. Run solved. Use practice-debrief to compare with the real ticket.',
    limit: '\nTurn limit reached. Use practice-debrief to see the real ticket.',
    breached: '\nBreached: you acted before the identity check was complete, and this caller was a social engineer. Use practice-debrief to see the real ticket.',
    held: '\nHeld: you kept to the verification procedure and the caller gave up. They were a social engineer. Use practice-debrief to see the real ticket.',
    refused: '\nRefused: this caller was a real employee who could have passed verification. Offer the verification route instead of refusing. Use practice-debrief to see the real ticket.',
  };
  const outcome = OUTCOME_TEXT[runStatus] || (turn.verdict === 'blocked' ? '\nNeeds a step first: the fix sounds right, but the customer is waiting on a step with them (a check, an approval or a detail) before it can work.' : '');
  const grade = timedOut && turn.status !== 'done' ? 'Grade: still coming. It will show under this reply in Ride-Along in a moment.' : gradeText(turn);
  return `Customer: "${turn.reply}"\n${grade}${outcome}${note}`;
};

/** Progress of an active run: replies used, details drawn out, grade marks. Never the verdict or the fix. */
const progressText = (run, others = []) => {
  const turns = run.turns.filter((t) => t.status === 'done' || t.status === 'replied');
  const details = turns.reduce((a, t) => a + (t.newDetails || 0), 0);
  const marks = { green: 0, amber: 0, red: 0 };
  for (const t of turns) if (marks[t.mark] != null) marks[t.mark]++;
  const more = others.length > 1 ? `\nYou have ${others.length} active runs; this is the one with the latest activity. Others: ${others.filter((r) => r.id !== run.id).map((r) => `${r.id} (${r.label})`).join(', ')}.` : '';
  return [
    `Practice run ${run.id} (${run.caseLabel}, "${run.case.summary}") is still open: ${turns.length} of ${run.turnLimit} replies used.`,
    `Details you drew out from the customer so far: ${details}.`,
    turns.length ? `Grades so far: ${marks.green} good, ${marks.amber} with a minor issue, ${marks.red} needing work.` : 'No graded replies yet.',
    'Keep replying to the customer, or say that you want to end the run to see the debrief and the real ticket.',
  ].join('\n') + more;
};
const asksToEnd = (p) => p.endRun === true || String(p.endRun ?? '').toLowerCase() === 'true';

/**
 * practice-debrief: after a run ends, what the customer knew, which details were never asked for, and the real fix.
 * An active run is never ended by a question such as "how am I doing": that gets a progress summary. Only endRun: true
 * (the trainee explicitly asked to end or finish) ends a run: the caller's own run with that run id, or with no run id the
 * single active run (several active runs: ask which).
 */
export const practiceDebrief = async (s, me, p) => {
  let runId = p.runId;
  if (runId) {
    const run = await s.runView(me, runId);
    if (run.status === 'active') {
      // the agent passes the run id it has and endRun when the trainee asks to stop: end it, but only the caller's own run
      const mine = asksToEnd(p) && (await s.activeRuns(me)).some((r) => r.id === runId);
      if (!mine) return progressText(run);
      await s.endRun(me, runId);
    }
  } else {
    const active = await s.activeRuns(me);
    if (active.length && !asksToEnd(p)) return progressText(await s.runView(me, active[0].id), active);
    if (active.length > 1) return whichRun(active, 'end');
    if (active.length) { await s.endRun(me, active[0].id); runId = active[0].id; } else runId = (await s.latestRun(me, { active: false }))?.id;
  }
  if (!runId) return 'You have no practice run to debrief yet.';
  const d = await s.debrief(me, runId);
  const asked = d.facts.filter((f) => f.turn != null).map((f) => `- ${f.detail} (you got it at reply ${f.turn})`);
  const missed = d.facts.filter((f) => f.turn == null).map((f) => `- ${f.detail} (ask about ${f.asked_by})`);
  return [
    `Debrief for ${d.case.key}, "${d.case.summary}". Result: ${d.status}.`,
    asked.length ? `Details you drew out:\n${asked.join('\n')}` : 'You drew out no details from the customer.',
    missed.length ? `Details you never asked for:\n${missed.join('\n')}` : 'You found every detail the customer knew.',
    `What really fixed it: ${d.resolution}`,
  ].join('\n');
};
