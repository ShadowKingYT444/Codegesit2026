// Lead flow 3: progress, weak spots and queue readiness for every trainee.
import { call } from './api.js';
import { useLoad, useAction, Spinner, ErrorBox, Lozenge, ERROR_LABEL, pct, dollars, Empty, statusTone, STATUS_LABEL, ago, RovoButton, reasonText, ConfirmButton, Skeleton, SkLine, SkBox, Icon } from './ui.jsx';

/** The shape of the team dashboard while it loads. */
export const DashboardSkeleton = () => (
  <Skeleton label="Loading team progress">
    <SkLine w={26} h={22} /><div className="sk-gap"><SkLine w={48} /></div>
    <div className="tiles sk-gap">{[0, 1, 2, 3].map((i) => <SkBox key={i} h={68} />)}</div>
    <div className="sk-gap"><SkBox h={160} /></div>
  </Skeleton>
);

const plainName = (name) => String(name || '').replace(/^Sample:\s*/, '');

export default function Team({ go }) {
  const d = useLoad(() => call('dashboard'));
  const ready = useAction(async (accountId, trackId) => { await call('confirmReady', { accountId, trackId }); await d.reload(); }, { success: 'Confirmed ready for the live queue' });
  const loadSample = useAction(async () => { await call('loadSampleTeam', {}); await d.reload(); }, { success: 'Sample team loaded' });
  const removeSample = useAction(async () => { await call('removeSampleTeam', {}); await d.reload(); }, { success: 'Sample team removed' });
  if (d.loading && !d.data) return <DashboardSkeleton />;
  if (d.error) return <ErrorBox error={d.error} code={d.code} onRetry={d.reload} />;
  const { trainees, overrides, gradedTurns, summary } = d.data;
  const sampleLoaded = d.data.sampleLoaded ?? trainees.some((t) => t.sample);
  const sampleButton = sampleLoaded
    ? <ConfirmButton question="Remove the sample trainees and their runs? Real trainees are not touched." confirmLabel="Remove sample team" onConfirm={removeSample.run} busy={removeSample.busy}>Remove sample team</ConfirmButton>
    : <button disabled={loadSample.busy} aria-busy={loadSample.busy} onClick={() => loadSample.run()}>{loadSample.busy ? 'Loading…' : 'Load sample team'}</button>;
  if (!trainees.length) {
    return (
      <div className="stack">
        <h1>Team progress</h1>
        <Empty title="No trainees yet" icon="team">
          Assign a practice track to someone to see their progress here. <button className="link" onClick={() => go('tracks')}>Go to tracks</button>
          <div className="pad">Or see what this page looks like with four fictional trainees, clearly labelled and easy to remove. {sampleButton}</div>
        </Empty>
        <ErrorBox error={loadSample.error} />
      </div>
    );
  }
  return (
    <div className="stack">
      <header className="row space">
        <div><h1>Team progress</h1><p className="muted">Solve rate, turns to solution and errors from each trainee's last 20 graded replies.</p></div>
        <div className="row">
          <RovoButton label="Who is ready?" prompt="Which of my Ride-Along trainees are ready for the live queue, and what should the others practise next?" />
          {sampleButton}
        </div>
      </header>
      {sampleLoaded && <div className="info-box" role="note"><Lozenge tone="info">Sample</Lozenge> {summary?.sampleTrainees || trainees.filter((t) => t.sample).length} fictional sample trainees are included in these numbers. Remove the sample team before you rely on them.</div>}
      <ErrorBox error={ready.error || loadSample.error || removeSample.error} />
      {summary && (
        <div className="tiles" role="list" aria-label="Team summary">
          <div className="tile" role="listitem"><div className="tile-n">{summary.repsWeek}</div><div className="tile-l">practice reps this week</div></div>
          <div className="tile" role="listitem"><div className="tile-n">{summary.readyConfirmed}<span className="tile-of"> / {summary.trainees}</span></div><div className="tile-l">ready for the live queue{summary.readyPending ? ` · ${summary.readyPending} to confirm` : ''}</div></div>
          <div className="tile" role="listitem"><div className="tile-n">{summary.repsToReady ?? '–'}</div><div className="tile-l">median reps to ready</div></div>
          <div className="tile" role="listitem"><div className="tile-n">{pct(summary.firstTrySolveRate)}</div><div className="tile-l">first-try solve rate</div></div>
          <div className="tile accent" role="listitem"><div className="tile-n">{summary.mistakesCaughtWeek ?? '–'}</div><div className="tile-l">KB/SOP mistakes caught in practice this week, not with a real customer</div></div>
          <div className="tile" role="listitem"><div className="tile-n">{pct(summary.overrideRate)}</div><div className="tile-l">grades marked wrong by leads</div></div>
        </div>
      )}
      <div className="panel">
        <table className="table">
          <thead><tr><th>Trainee</th><th>Runs</th><th>Solve rate</th><th>Turns to solve</th><th>Clean replies</th><th>Weak spots</th><th>Queue readiness</th></tr></thead>
          <tbody>
            {trainees.map((t) => (
              <tr key={t.accountId}>
                <td><button className="link" onClick={() => go('trainee', { accountId: t.accountId, name: t.name })}>{plainName(t.name)}</button>{t.sample && <Lozenge tone="info">Sample</Lozenge>}</td>
                <td>{t.runs}</td>
                <td>{pct(t.solveRate)}</td>
                <td>{t.turnsToSolve ?? '–'}</td>
                <td>{pct(t.greenRate)}</td>
                <td>{t.weakSpots.top.slice(0, 2).map((ty) => <Lozenge key={ty} tone="warn">{ERROR_LABEL[ty]}</Lozenge>)}{!t.weakSpots.top.length && <span className="muted">–</span>}</td>
                <td>
                  {t.tracks.map((tr) => (
                    <div key={tr.id} className="small">
                      {tr.name}: {tr.solved}/{tr.total}{' '}
                      {tr.confirmed ? <Lozenge tone="good">Ready for queue</Lozenge> : tr.ready ? <button className="primary small" disabled={ready.busy} onClick={() => ready.run(t.accountId, tr.id)}>Confirm ready</button> : <span className="muted">not yet</span>}
                    </div>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="muted small">Leads marked {overrides} of {gradedTurns} recent grades as wrong.</p>
    </div>
  );
}

export function Trainee({ accountId, name, go }) {
  const s = useLoad(() => call('traineeStats', { accountId }), [accountId]);
  if (s.loading && !s.data) return <Spinner />;
  if (s.error) return <ErrorBox error={s.error} code={s.code} onRetry={s.reload} />;
  const d = s.data;
  const types = Object.entries(d.weakSpots.byType);
  const max = Math.max(0.01, ...types.map(([, v]) => v.rate));
  return (
    <div className="stack">
      <header><button className="link" onClick={() => go('team')}><Icon name="back" size={12} /> Team</button><h1>{plainName(name)}{d.sample && <Lozenge tone="info">Sample</Lozenge>}</h1>
        <p className="muted">{d.runs} runs · solve rate {pct(d.solveRate)} · first-try solve rate {pct(d.firstTrySolveRate)} · {d.turnsToSolve ?? '–'} turns to solve · model cost {dollars(d.cost)}</p></header>
      <div className="two-col">
        <section className="panel">
          <h3>Errors by type <span className="muted small">smoothed rate over the last {d.weakSpots.turns} replies</span></h3>
          <ul className="bars">
            {types.map(([ty, v]) => (
              <li key={ty}><span className="bar-label">{ERROR_LABEL[ty]}</span><span className="bar"><span style={{ width: `${Math.round(100 * v.rate / max)}%` }} className={v.errors ? 'hot' : ''} /></span><span className="bar-n">{v.errors}</span></li>
            ))}
          </ul>
          <h3>By request type</h3>
          <table className="table"><thead><tr><th>Request type</th><th>Replies</th><th>With errors</th></tr></thead>
            <tbody>{Object.entries(d.weakSpots.byRequestType).map(([rt, v]) => <tr key={rt}><td>{rt}</td><td>{v.turns}</td><td>{v.errors}</td></tr>)}</tbody></table>
        </section>
        <aside className="stack">
          <div className="panel">
            <h3>Next practice tickets</h3>
            <ol className="plain">{d.picks.map((p) => <li key={p.caseId}><strong>{p.key}</strong> {p.summary}<div className="muted small">{p.reasons.map(reasonText).join(' · ') || p.requestType}</div></li>)}</ol>
          </div>
          <div className="panel">
            <h3>Recent runs</h3>
            <ul className="plain">{d.recentRuns.map((r) => <li key={r.id}>{r.status === 'active' ? <span>In progress</span> : <button className="link" onClick={() => go('debrief', { runId: r.id, lead: true })}>Open debrief</button>} <Lozenge tone={statusTone(r.status)}>{STATUS_LABEL[r.status]}</Lozenge> <span className="muted small">{r.turns} replies · {ago(r.startedAt)}</span></li>)}</ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
