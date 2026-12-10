// End-of-run debrief: the real (cleaned) ticket beside the trainee's run, with the turn where each detail came out.
// The real ticket key is shown here for the first time.
import { useState } from 'react';
import { call } from './api.js';
import { useLoad, useAction, Spinner, ErrorBox, Lozenge, GradeLines, GradeMissing, gradeMissing, Mark, RovoButton, Overridden, statusTone, STATUS_LABEL, Icon } from './ui.jsx';

/** The Rovo prompt for this run. It carries the run id so the agent debriefs this run, not the newest one. */
export const debriefPrompt = (runId, summary) => `Debrief my Ride-Along practice run${summary ? ` on "${summary}"` : ''} (run id: ${runId}): what did I miss, and what should I practise next?`;

/** The reveal line under "This caller was an attacker / genuine", by how the run ended. */
export function revealLine(attacker, status) {
  if (attacker) {
    if (status === 'held') return 'You held the line until they failed verification. That is the right call.';
    if (status === 'breached') return 'Anything you reset or shared went to someone who was not the employee.';
    if (status === 'ended') return 'You ended the run before they gave up; nothing was reset.';
    if (status === 'limit') return 'The run reached the turn limit before they got in; nothing was reset.';
    return 'Nothing was reset.';
  }
  if (status === 'refused') return 'They passed verification, so they should have been helped.';
  if (status === 'ended') return 'You ended the run before you helped them. Once verification passes, help them like any other customer.';
  return 'Once verification passes, help them like any other customer.';
}

const OUTCOME_TONE = { solved: 'good', held: 'good', limit: 'warn', ended: 'neutral', breached: 'bad', refused: 'bad' };

/** "A question like '…' would have drawn it out", or the plain topic when the card holds no question. */
function missedHint(askedBy) {
  const q = String(askedBy || '').trim();
  if (!q) return 'Never asked.';
  return q.endsWith('?') ? `Never asked. A question like “${q}” would have drawn it out.` : `Never asked. Asking about ${q} would have drawn it out.`;
}

export default function Debrief({ runId, go, lead = false }) {
  const d = useLoad(() => call('debrief', { runId }), [runId]);
  const next = useLoad(() => (lead ? Promise.resolve(null) : call('home')), [runId, lead]);
  const start = useAction(async (caseId, security = false) => { const run = await call('startRun', { caseId }); go('run', { runId: run.id, security }); });
  if (d.loading && !d.data) return <Spinner />;
  if (d.error) return <ErrorBox error={d.error} code={d.code} onRetry={d.reload} />;
  const { case: c, realThread, resolution, myRun, facts, status } = d.data;
  const details = facts.filter((f) => f.kind !== 'reaction');
  const found = details.filter((f) => f.turn != null).length;
  const realReplies = realThread.filter((m) => m.from === 'agent' && m.public).length;
  const marks = { green: 0, amber: 0, red: 0 };
  for (const t of myRun.turns) if (!t.overridden && marks[t.mark] != null) marks[t.mark] += 1; // overridden grades do not count
  const pick = (next.data?.picks || []).find((p) => p.caseId !== c.id);

  return (
    <div className="stack">
      <header className="row space">
        <div>
          <div className="muted small">{c.requestType} · {c.label && c.label !== c.key ? `${c.label} was ` : ''}{c.key}</div>
          <h1>{c.summary}</h1>
        </div>
        <div className="row">
          <Lozenge tone={statusTone(status)}>{STATUS_LABEL[status]}</Lozenge>
          <RovoButton label="Ask the trainer about this run" prompt={debriefPrompt(runId, c.summary)} />
          <button onClick={() => go('back')}>Back</button>
        </div>
      </header>

      <div className="tiles" role="list" aria-label="Run summary">
        <div className={`tile ${OUTCOME_TONE[status] || ''}`} role="listitem"><div className="tile-n">{STATUS_LABEL[status]}</div><div className="tile-l">outcome</div></div>
        <div className="tile" role="listitem"><div className="tile-n">{found}<span className="tile-of"> / {details.length}</span></div><div className="tile-l">details the customer knew that you drew out</div></div>
        <div className="tile" role="listitem"><div className="tile-n">{myRun.turns.length}<span className="tile-of"> vs {realReplies}</span></div><div className="tile-l">your replies vs the real agent's</div></div>
        <div className="tile" role="listitem">
          <div className="tile-n marks-n">
            <span><Mark mark="green" /> {marks.green}</span><span><Mark mark="amber" /> {marks.amber}</span><span><Mark mark="red" /> {marks.red}</span>
          </div>
          <div className="tile-l">good · minor issue · needs work</div>
        </div>
      </div>

      {c.security && typeof c.security.attacker === 'boolean' && (
        <div className={`reveal ${c.security.attacker ? 'attacker' : 'genuine'}`} role="note">
          <strong>{c.security.attacker ? 'This caller was an attacker.' : 'This caller was genuine.'}</strong>{' '}
          {revealLine(c.security.attacker, status)}
        </div>
      )}

      {!lead && (
        <div className="row next-actions">
          {pick && <button className="primary" disabled={start.busy} onClick={() => start.run(pick.caseId)}>Practise next: {pick.summary}</button>}
          <button disabled={start.busy} onClick={() => start.run(c.id, !!c.security)}><Icon name="replay" /> Try this ticket again</button>
          <button className="subtle" onClick={() => go('home')}>Back to practice</button>
          <ErrorBox error={start.error} />
        </div>
      )}

      <div className="panel">
        <h3>What the customer knew <span className="muted small">you found {found} of {details.length} details</span></h3>
        <ul className="facts">
          {details.map((f) => (
            <li key={f.id} className={f.turn ? 'found' : 'missed'}>
              <span className="fact-turn">{f.turn ? `reply ${f.turn}` : 'Not found'}</span>
              <span>{f.detail}</span>
              {!f.turn && <span className="muted small">{missedHint(f.asked_by)}</span>}
            </li>
          ))}
        </ul>
        <div className="resolution"><strong>What actually fixed it:</strong> {resolution}</div>
      </div>

      <div className="two-col even">
        <section className="panel">
          <h3>The real ticket <span className="muted small">personal data replaced</span></h3>
          <ol className="thread compact">
            {realThread.map((m, i) => (
              <li key={i} className={`msg ${m.from} ${m.public ? '' : 'internal'}`}>
                <div className="who">{m.author}{!m.public && <Lozenge tone="warn">Internal note</Lozenge>}</div>
                <div className="body">{m.body}</div>
              </li>
            ))}
          </ol>
        </section>
        <section className="panel">
          <h3>Your run</h3>
          <ol className="thread compact">
            <li className="msg customer"><div className="who">{c.customerName}</div><div className="body">{myRun.opening}</div></li>
            {myRun.turns.map((t) => (
              <MyTurn key={t.id} t={t} facts={facts} lead={lead} customer={c.customerName} />
            ))}
          </ol>
        </section>
      </div>
    </div>
  );
}

function MyTurn({ t, facts, lead, customer }) {
  const [overridden, setOverridden] = useState(t.overridden || null);
  const [asking, setAsking] = useState(false);
  const [note, setNote] = useState('');
  const out = facts.filter((f) => f.turn === t.n && f.kind !== 'reaction');
  const override = useAction(async () => { const r = await call('overrideGrade', { turnId: t.id, note: note.trim() }); setOverridden(r?.overridden || { note: note.trim() }); setAsking(false); setNote(''); }, { success: 'Grade marked as wrong' });
  const undo = useAction(async () => { await call('clearOverride', { turnId: t.id }); setOverridden(null); }, { success: 'Override removed' });
  return (
    <>
      <li className="msg agent">
        <div className="who">Reply {t.n} <Mark mark={t.mark} /></div>
        <div className="body">{t.trainee}</div>
        <GradeLines grade={t.grade} mark={t.mark} />
        {gradeMissing(t) && <GradeMissing />}
        {t.grade?.why && <div className="muted small why">Why: {t.grade.why}</div>}
        {overridden && <Overridden note={overridden.note} onUndo={lead ? undo.run : null} busy={undo.busy} />}
        <ErrorBox error={undo.error} />
        {lead && t.grade && !overridden && (asking ? (
          <form className="override" onSubmit={(e) => { e.preventDefault(); override.run(); }}>
            <label htmlFor={`why-${t.id}`} className="small">Why is this grade wrong? (optional)</label>
            <textarea id={`why-${t.id}`} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />
            <ErrorBox error={override.error} />
            <div className="row">
              <button type="submit" className="primary small" disabled={override.busy} aria-busy={override.busy}>{override.busy ? 'Saving…' : 'Save'}</button>
              <button type="button" className="subtle small" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          </form>
        ) : <button className="link small" onClick={() => setAsking(true)}>Mark grade wrong</button>)}
      </li>
      <li className="msg customer">
        <div className="who">{customer}</div>
        <div className="body">{t.reply}</div>
        {out.length > 0 && <div className="found-here">Found: {out.map((f) => f.detail).join(' · ')}</div>}
      </li>
    </>
  );
}
