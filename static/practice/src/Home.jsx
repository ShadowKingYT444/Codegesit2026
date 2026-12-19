// Trainee home: a first-run demo ticket, suggested tickets, runs to continue, assigned tracks and weak spots.
// Leads also see the site's other tracks (not assigned to them) in their own group.
import { useRef } from 'react';
import { call } from './api.js';
import { useLoad, useAction, ErrorBox, Lozenge, statusTone, STATUS_LABEL, ago, Empty, ERROR_LABEL, pct, reasonText, plural, SecurityBadge, isSecurityTrack, Icon, Skeleton, SkLine, SkBox } from './ui.jsx';

export const HOOK = "Not a quiz: the customer won't tell you until you ask.";

/** The shape of Home while it loads. */
export const HomeSkeleton = () => (
  <Skeleton label="Loading your practice">
    <SkLine w={22} h={22} />
    <div className="sk-gap"><SkBox h={92} /></div>
    <div className="two-col sk-gap"><div><SkBox h={180} /></div><div><SkBox h={120} /></div></div>
  </Skeleton>
);

export default function Home({ go, ctx }) {
  const secIds = useRef(new Set()); // Red Caller case ids, so the run screen hides verdicts even on older run views
  const home = useLoad(() => call('home'));
  const starter = useAction(async (caseId) => { const run = await call('startRun', { caseId }); go('run', { runId: run.id, security: secIds.current.has(caseId) }); });
  const demo = useAction(async () => { const r = await call('startDemo', {}); go('run', { runId: r.runId }); });
  const start = starter.run;
  if (home.loading && !home.data) return <HomeSkeleton />;
  if (home.error) return <ErrorBox error={home.error} code={home.code} onRetry={home.reload} />;
  const { tracks, runs, picks, weakSpots } = home.data;
  secIds.current = new Set(tracks.filter(isSecurityTrack).flatMap((t) => t.cases.map((c) => c.id)));
  const canDemo = home.data.canStartDemo ?? ctx.canStartDemo;
  const mine = tracks.filter((t) => t.assigned !== false);
  const others = tracks.filter((t) => t.assigned === false);
  const active = runs.filter((r) => r.status === 'active');
  const busy = starter.busy || demo.busy;
  const open = (r) => go(r.status === 'active' ? 'run' : 'debrief', { runId: r.id, security: secIds.current.has(r.caseId) });

  const othersGroup = others.length > 0 && (
    <section className="stack" aria-labelledby="other-tracks">
      <h2 id="other-tracks">Other tracks on this site <span className="muted small">not assigned to you · you can practise them as a lead</span></h2>
      {others.map((t) => <TrackTable key={t.id} t={t} start={start} busy={busy} />)}
    </section>
  );

  if (!mine.length) {
    return (
      <div className="stack">
        <ErrorBox error={starter.error || demo.error} />
        {canDemo ? (
          <section className="first-run" aria-labelledby="first-run">
            <div>
              <h1 id="first-run" className="first-run-title">Try a practice ticket now</h1>
              <p>A fictional IT desk customer can't connect to the VPN before a client call. They only give a detail when you ask the right question, and every reply you send is checked against the team's KB and SOPs. Takes about three minutes.</p>
              <p className="muted small">Practice only: nothing here touches the live queue.{ctx.isLead ? ' Then build a track from your own solved tickets and assign it to new agents.' : ''}</p>
            </div>
            <div className="first-run-go">
              <p className="hook">{HOOK}</p>
              <button className="primary hero-go" disabled={busy} aria-busy={demo.busy} onClick={() => demo.run()}><Icon name="play" /> {demo.busy ? 'Opening the ticket…' : 'Start the practice ticket'}</button>
              {ctx.isLead && <button className="link" onClick={() => go('tracks')}>Build a track instead</button>}
            </div>
          </section>
        ) : (
          <><h1>Practice</h1><Empty title="No practice track yet" icon="doc">
            {ctx.isLead ? <>Give new agents practice reps on your own solved tickets, before they meet a live customer. Build a track from your solved tickets or a demo pack, then assign it to trainees. <button className="link" onClick={() => go('tracks')}>Build a track</button></> : 'Ask your team lead to assign you a Ride-Along practice track.'}
          </Empty></>
        )}
        {active.length > 0 && <Continue runs={active} open={open} />}
        {othersGroup}
      </div>
    );
  }

  const [hero, ...more] = picks;
  return (
    <div className="stack">
      <header className="page-head">
        <h1>Practice</h1>
        <p className="muted">{HOOK} Every reply is checked against your team's KB and SOPs.</p>
      </header>
      <ErrorBox error={starter.error || demo.error} />
      {!hero && !active.length && (
        <Empty title="Every suggested ticket is done" icon="check">Nice work. Replay any ticket below to beat your last run{canDemo ? <>, or <button className="link" disabled={busy} onClick={() => demo.run()}>try the demo ticket</button></> : ''}.</Empty>
      )}
      {hero && (
        <section className="hero" aria-labelledby="next-up">
          <div className="hero-text">
            <h2 id="next-up" className="hero-k">Next up</h2>
            <div className="hero-title">{hero.summary}</div>
            <div className="muted small">{hero.label || 'Practice case'} · {hero.requestType}{hero.reasons.length > 0 && <> · why: {hero.reasons.map(reasonText).join(' · ')}</>}</div>
          </div>
          <button className="primary hero-go" disabled={busy} aria-busy={starter.busy} onClick={() => start(hero.caseId)}><Icon name="play" /> {starter.busy ? 'Starting…' : 'Start practice'}</button>
        </section>
      )}
      {active.length > 0 && <Continue runs={active} open={open} />}
      {more.length > 0 && (
        <section>
          <h2>Also suggested for you</h2>
          <p className="muted">Picked from your weak spots and the request types you haven't practised yet.</p>
          <div className="cards">
            {more.map((p) => (
              <div key={p.caseId} className="card">
                <div className="card-key">{p.requestType}</div>
                <div className="card-title">{p.summary}</div>
                {p.reasons.length > 0 && <div className="muted small">{p.reasons.map(reasonText).join(' · ')}</div>}
                <div className="card-foot"><button disabled={busy} onClick={() => start(p.caseId)}>Practise</button></div>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="two-col">
        <section className="stack">
          {mine.map((t) => <TrackTable key={t.id} t={t} start={start} busy={busy} />)}
          {canDemo && !mine.some((t) => t.source === 'demo') && (
            <p className="muted small">Want a quick warm-up? <button className="link" disabled={busy} onClick={() => demo.run()}>Try the demo practice ticket</button></p>
          )}
          {othersGroup}
        </section>
        <aside className="stack">
          <div className="panel">
            <h3>Your weak spots</h3>
            {weakSpots.turns === 0 ? <p className="muted">No graded replies yet. Your repeated mistakes show here after a few replies.</p> : (
              <>
                <p className="muted small">From your last {weakSpots.turns} graded replies.</p>
                {weakSpots.top.length === 0 ? <p>No repeated errors. Nice work.</p> : (
                  <ul className="plain">{weakSpots.top.map((ty) => <li key={ty}><strong>{ERROR_LABEL[ty]}</strong> <span className="muted">in {weakSpots.byType[ty].errors} replies</span></li>)}</ul>
                )}
                <h4>By request type</h4>
                <ul className="plain">{Object.entries(weakSpots.byRequestType).map(([rt, v]) => <li key={rt}>{rt}: <span className="muted">errors in {v.errors} of {v.turns} · {pct(Math.round(100 * (1 - v.errors / v.turns)))} clean</span></li>)}</ul>
              </>
            )}
          </div>
          <div className="panel">
            <h3>Recent runs</h3>
            {runs.length === 0 ? <p className="muted">No runs yet. A run takes about three minutes.</p> : (
              <ul className="plain">
                {runs.slice(0, 8).map((r) => (
                  <li key={r.id}>
                    <button className="link" onClick={() => open(r)}>{r.summary || r.label}</button>{' '}
                    <Lozenge tone={statusTone(r.status)}>{STATUS_LABEL[r.status]}</Lozenge> <span className="muted small">{plural(r.turns, 'reply', 'replies')}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}

function Continue({ runs, open }) {
  return (
    <section>
      <h2>Continue</h2>
      <div className="cards">
        {runs.map((r) => (
          <button key={r.id} className="card action" onClick={() => open(r)}>
            <div className="card-key">{r.label || 'Practice case'}</div><div className="card-title">{r.summary}</div>
            <div className="muted small">{plural(r.turns, 'reply', 'replies')} · started {ago(r.startedAt)}</div>
          </button>
        ))}
      </div>
    </section>
  );
}

function TrackTable({ t, start, busy }) {
  return (
    <div className="panel">
      <h2>{t.name} {isSecurityTrack(t) && <SecurityBadge />} <span className="muted small">{t.cases.filter((c) => c.solved).length} of {t.cases.length} {isSecurityTrack(t) ? 'done' : 'solved'}</span></h2>
      {isSecurityTrack(t) && <p className="muted small">Some of these callers are attackers. Verify before you reset or share anything.</p>}
      <table className="table">
        <thead><tr><th>Request type</th><th>Ticket</th><th aria-label="Action" /></tr></thead>
        <tbody>
          {t.cases.map((c) => (
            <tr key={c.id}>
              <td className="nowrap">{c.requestType}</td>
              <td>{c.summary}</td>
              <td className="right nowrap">
                {c.solved ? (
                  <span className="row end">
                    <Lozenge tone="good">{isSecurityTrack(t) ? 'Done' : 'Solved'}</Lozenge>
                    <button className="subtle small" disabled={busy} onClick={() => start(c.id)} aria-label={`Replay ${c.summary}`}><Icon name="replay" size={14} /> Replay</button>
                  </span>
                ) : <button disabled={busy} onClick={() => start(c.id)}>Practise</button>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
