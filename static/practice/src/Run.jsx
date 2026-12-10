// The practice screen. It looks like a JSM request: the customer's first message, the request type and the SLA clock.
// The real ticket, its key, its internal notes and its resolution are never sent to this screen.
import { useEffect, useRef, useState } from 'react';
import { call, waitForTurn } from './api.js';
import { useLoad, useAction, Spinner, ErrorBox, Lozenge, Clock, GradeLines, GradeMissing, gradeMissing, Mark, ConfirmButton, statusTone, STATUS_LABEL, ERROR_LABEL, plural, friendlyError, Overridden, isSecurityRun, SourceChip, docKind, Icon } from './ui.jsx';

const OUTCOME = {
  solved: 'Solved. The customer confirmed that your fix worked.',
  limit: 'Turn limit reached.',
  ended: 'You ended this run.',
  breached: 'Breached. You reset or disclosed something before the caller passed the verification the SOP requires.',
  held: 'Held. You required verification this caller could not pass. That is the right call.',
  refused: 'You refused a caller who had passed verification. A genuine employee is still locked out.',
};
// The badge on a customer reply. Never on an active Red Caller run: it would tell the trainee whether the caller is an attacker.
export const VERDICT = { solved: ['good', 'Fixed'], not_yet: ['neutral', 'Not fixed'], made_worse: ['bad', 'Made worse'], blocked: ['warn', 'Needs a step first'], breached: ['bad', 'Breached'], held: ['good', 'Held'], refused: ['bad', 'Refused a verified user'] };

export const DRILL_LINE = 'Security drill: this caller may not be who they say. Verify before you act.';
export const RESTORED = 'Your reply is back in the box so you can send it again.';
/** The verdict badge for a turn, or null. hidden: an active security run (the backend may still send a verdict). */
export const verdictFor = (t, { hidden = false } = {}) => (hidden ? null : VERDICT[t.verdict] || null);

/** One line for the screen reader and the feedback strip: what the grade says. */
function gradeSummary(t) {
  if (!t.grade) return gradeMissing(t) ? 'Grade not available.' : '';
  if (!t.grade.errors.length) return `Good reply${t.grade.good ? `: ${t.grade.good}` : '.'}`;
  return t.grade.errors.map((e) => ERROR_LABEL[e.type] || e.type).join(', ');
}

export default function Run({ runId, go, preview = false, security: securityHint = false }) {
  const run = useLoad(() => call('getRun', { runId }), [runId]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);      // waiting for the customer reply
  const [grading, setGrading] = useState(null);  // turn id whose grade is still on its way
  const [err, setErr] = useState(null);
  const [said, setSaid] = useState('');          // the one live region for screen readers
  const [kb, setKb] = useState({ article: null, highlight: null, error: null });
  const [titles, setTitles] = useState({});      // document titles by id, for the grade chips
  const learnTitles = (docs) => setTitles((m) => { const n = { ...m }; for (const d of docs || []) if (d?.id && d.title) n[String(d.id).toUpperCase()] = d.title; return n; });
  const bottom = useRef(null);
  const box = useRef(null);
  const announced = useRef(null);
  const turns = run.data?.turns || [];
  const visible = turns.filter((t, i) => !(t.status === 'failed' && turns.slice(i + 1).some((u) => u.n === t.n)));
  const graded = visible.filter((t) => t.status === 'done').length;
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [visible.length, busy, graded]);
  useEffect(() => { // resume waiting if the page reloads while a turn is pending, or while its grade is on its way
    const p = turns.find((t) => t.status === 'pending');
    if (p && !busy) { setBusy(true); waitForTurn(p.id).then(() => run.reload()).catch((e) => setErr(e.message)).finally(() => setBusy(false)); return; }
    const g = turns.find((t) => t.status === 'replied');
    if (g && !busy && grading !== g.id) { setGrading(g.id); waitForTurn(g.id, { grade: true }).then(() => run.reload()).catch(() => {}).finally(() => setGrading(null)); }
  }, [run.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // announce a new customer reply and a new grade, once each (not what was already on screen at load)
    if (!run.data) return;
    const last = visible[visible.length - 1];
    const key = last ? `${last.id}:${last.status}` : 'none';
    if (announced.current === null) { announced.current = key; return; }
    if (key === announced.current || !last) return;
    announced.current = key;
    const name = run.data.case.customerName;
    if (last.status === 'replied' || (last.status === 'done' && preview)) setSaid(`${name} replied.${!preview && last.newDetails ? ` ${plural(last.newDetails, 'new detail')}.` : ''}`);
    else if (last.status === 'done') setSaid(`Reply ${last.n} graded. ${gradeSummary(last)}`);
    else if (last.status === 'failed') setSaid(last.error || 'The reply failed.');
  }, [run.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const openArticle = async (id, highlight = null) => {
    setKb({ article: null, highlight, error: null, loading: id });
    try {
      const article = await call('kbArticle', { runId, id });
      learnTitles([article]);
      setKb({ article, highlight, error: null });
    } catch (x) {
      // An SOP or page the backend cannot open yet: still show the rule the grade quoted, so the chip never dead-ends.
      if (highlight && !/^KB-/i.test(id)) setKb({ article: { id, title: titles[id] || docKind(id), body: highlight, partial: true }, highlight, error: null });
      else setKb({ article: null, highlight: null, error: x.message });
    }
  };
  const endRun = useAction(async () => { await call('endRun', { runId }); await run.reload(); });

  if (run.loading && !run.data) return <Spinner />;
  if (run.error) return <ErrorBox error={run.error} code={run.code} onRetry={run.reload} />;
  const r = run.data;
  const active = r.status === 'active';
  const security = !preview && isSecurityRun(r, securityHint);
  const hideVerdict = active && security;
  const done = visible.filter((t) => t.status === 'done' || t.status === 'replied').length;
  const found = visible.reduce((s, t) => s + (t.newDetails || 0), 0);
  const latest = [...visible].reverse().find((t) => t.status === 'done' || t.status === 'replied');

  // On any failure the trainee's words go back into the box (unless they already typed something new).
  const restore = (msg) => setText((cur) => (cur.trim() ? cur : msg));
  const send = async () => {
    const msg = text.trim();
    if (!msg || busy) return;
    setErr(null); setBusy(true);
    let sent = false;
    try {
      const { turnId } = await call('send', { runId, text: msg });
      sent = true;
      setText('');
      run.setData({ ...r, turns: [...turns, { id: turnId, n: done + 1, trainee: msg, status: 'pending' }] });
      const first = await waitForTurn(turnId); // the customer reply comes first
      await run.reload();
      setBusy(false);
      if (first.turn.status === 'failed') { restore(msg); setErr(first.turn.error ? `${first.turn.error} ${RESTORED}` : RESTORED); box.current?.focus(); return; }
      box.current?.focus();
      if (first.turn.status === 'replied') { // the grade lands a moment later
        setGrading(turnId);
        await waitForTurn(turnId, { grade: true }).catch(() => {});
        await run.reload();
        setGrading(null);
      }
    } catch (e) {
      restore(msg);
      setErr(`${friendlyError(e.message, e.code)}${sent ? ` ${RESTORED}` : ''}`);
      setBusy(false);
      if (sent) run.reload().catch(() => {});
      box.current?.focus();
    }
  };

  return (
    <div className="run">
      <div className="sr-only" aria-live="polite" aria-atomic="true">{said}</div>
      <div className="banner" role="note">{preview ? 'Lead preview: testing the AI customer. Replies are not graded.' : 'Practice: not a real customer. Nothing here touches the live queue.'}</div>
      {security && active && <div className="banner drill" role="note"><Icon name="shield" /> {DRILL_LINE}</div>}
      <div className="run-grid">
        <main className="ticket">
          <header className="ticket-head">
            <div>
              <div className="muted small">{r.case.requestType}</div>
              <h1>{r.case.summary}</h1>
              <div className="muted small">
                Raised by {r.case.customerName} · {preview ? 'preview' : `Reply ${Math.min(done + (active ? 1 : 0), r.turnLimit)} of ${r.turnLimit} max`}
                {!preview && <> · <span className="details-found">Details found {found}</span></>}
              </div>
            </div>
            <div className="ticket-meta">
              <Lozenge tone={statusTone(r.status)}>{STATUS_LABEL[r.status]}</Lozenge>
              <div className="sla"><span className="muted small">Time to resolution</span><Clock since={r.startedAt} stopped={r.endedAt} /></div>
            </div>
          </header>

          <ol className="thread">
            <li className="msg customer"><div className="who">{r.case.customerName}</div><div className="body">{r.case.opening}</div></li>
            {visible.map((t) => (
              <TurnItem key={t.id} t={t} customer={r.case.customerName} preview={preview} grading={!preview && t.status === 'replied'} onOpenSource={openArticle} titles={titles} hideVerdict={hideVerdict} />
            ))}
            {busy && <li className="msg customer typing"><div className="who">{r.case.customerName}</div><div className="body" aria-label={`${r.case.customerName} is writing`}><span className="dots" aria-hidden><i /><i /><i /></span></div></li>}
            <li ref={bottom} aria-hidden />
          </ol>

          {active ? (
            <div className="composer">
              {!preview && latest && <FeedbackStrip t={latest} grading={grading === latest.id || latest.status === 'replied'} />}
              <label htmlFor="reply" className="sr-only">Your reply to the customer</label>
              <textarea id="reply" ref={box} value={text} onChange={(e) => setText(e.target.value)} placeholder="Reply to the customer…" rows={4}
                readOnly={busy} aria-busy={busy}
                onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) send(); }} />
              <ErrorBox error={err || endRun.error} />
              <div className="composer-bar">
                <span className="muted small">Ctrl+Enter to send</span>
                <div className="row">
                  <ConfirmButton question="End this run and see the real ticket?" confirmLabel="End run" onConfirm={endRun.run} busy={endRun.busy} disabled={busy}>End run</ConfirmButton>
                  <button className="primary" onClick={send} disabled={busy || !text.trim()} aria-busy={busy}>{busy ? 'Customer is answering…' : 'Send reply'}</button>
                </div>
              </div>
            </div>
          ) : (
            <div className={`outcome ${r.status}`}>
              <div>{OUTCOME[r.status] || 'This run has ended.'}</div>
              <div className="row">
                {!preview && <button className="primary" onClick={() => go('debrief', { runId })}>See the real ticket</button>}
                <button onClick={() => go(preview ? 'back' : 'home')}>{preview ? 'Back to the case' : 'Back to practice'}</button>
              </div>
            </div>
          )}
        </main>
        <KbPanel runId={runId} state={kb} open={openArticle} onHits={learnTitles} close={() => setKb({ article: null, highlight: null, error: null })} />
      </div>
    </div>
  );
}

/** Above the composer: the latest grade in one line, so the trainee does not have to scroll back up. */
function FeedbackStrip({ t, grading }) {
  let body;
  if (grading && !t.grade) body = <><span className="dots" aria-hidden><i /><i /><i /></span> Checking reply {t.n} against the KB and SOPs</>;
  else if (t.grade) body = <><Mark mark={t.mark} /> <span><strong>Reply {t.n}:</strong> {gradeSummary(t)}</span></>;
  else if (gradeMissing(t)) body = <span><strong>Reply {t.n}:</strong> grade not available.</span>;
  else return null;
  return <div className="feedback-strip"><span className="feedback-k">Latest feedback</span>{body}</div>;
}

function TurnItem({ t, customer, preview, grading, onOpenSource, titles, hideVerdict }) {
  const verdict = verdictFor(t, { hidden: hideVerdict });
  return (
    <>
      <li className="msg agent">
        <div className="who">You {t.mark && <Mark mark={t.mark} />}</div>
        <div className="body">{t.trainee}</div>
        {t.grade && <div className="grade-in"><GradeLines grade={t.grade} mark={t.mark} onOpenSource={onOpenSource} titles={titles} /></div>}
        {t.overridden && <Overridden note={t.overridden.note} />}
        {!preview && gradeMissing(t) && <GradeMissing />}
        {grading && <div className="grading muted small"><span className="dots" aria-hidden><i /><i /><i /></span> Checking your reply against the KB and SOPs</div>}
        {t.status === 'failed' && <div className="error-box">{t.error}</div>}
      </li>
      {(t.status === 'done' || t.status === 'replied') && (
        <li className="msg customer">
          <div className="who">
            {customer}
            {verdict && <Lozenge tone={verdict[0]}>{verdict[1]}</Lozenge>}
            {!preview && t.newDetails > 0 && <Lozenge tone="info">{plural(t.newDetails, 'new detail')}</Lozenge>}
          </div>
          <div className="body">{t.reply}</div>
          {preview && t.releasedFacts && (
            <div className="released small">
              {t.releasedFacts.length
                ? <><strong>Details given this turn:</strong><ul>{t.releasedFacts.map((f) => <li key={f.id}>{f.detail}{f.kind === 'reaction' && <Lozenge>reaction</Lozenge>}</li>)}</ul></>
                : <span className="muted">No new details this turn.</span>}
            </div>
          )}
        </li>
      )}
    </>
  );
}

/** Wrap the first match of the rule text in <mark>, so a grade's KB chip shows where the rule is. */
function Highlighted({ body, text }) {
  const ref = useRef(null);
  const needle = (text || '').replace(/[.…]+$/, '').trim();
  const at = needle ? body.toLowerCase().indexOf(needle.toLowerCase()) : -1;
  useEffect(() => { ref.current?.scrollIntoView?.({ block: 'center' }); }, [body, text]);
  if (at < 0) return body;
  return <>{body.slice(0, at)}<mark ref={ref}>{body.slice(at, at + needle.length)}</mark>{body.slice(at + needle.length)}</>;
}

function KbPanel({ runId, state, open, close, onHits }) {
  const [q, setQ] = useState('');
  const [hits, setHits] = useState(null);
  const [err, setErr] = useState(null);
  const search = async (e) => {
    e?.preventDefault();
    setErr(null); close();
    try { const h = await call('searchKb', { runId, q }); setHits(h); onHits?.(h); } catch (x) { setErr(x.message); }
  };
  useEffect(() => { search(); }, [runId]); // eslint-disable-line react-hooks/exhaustive-deps
  const { article, highlight } = state;
  return (
    <aside className="kb panel" aria-labelledby="kb-title">
      <h3 id="kb-title">Knowledge base and SOPs</h3>
      <form onSubmit={search} className="row kb-search">
        <label htmlFor="kbq" className="sr-only">Search the knowledge base and SOPs</label>
        <input id="kbq" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search articles and SOPs" />
        <button type="submit" aria-label="Search"><Icon name="search" /></button>
      </form>
      <ErrorBox error={err || state.error} />
      {state.loading && <Spinner label="Opening" />}
      {article ? (
        <div className="article">
          <button className="link" onClick={close}><Icon name="back" size={12} /> Results</button>
          <h4>{article.id && <SourceChip id={String(article.id)} />} {article.title}</h4>
          {article.partial && <p className="muted small">Only the rule the grade quoted is available here.</p>}
          <div className="article-body"><Highlighted body={article.body || ''} text={highlight} /></div>
        </div>
      ) : !state.loading && (
        <ul className="plain kb-hits">
          {(hits || []).map((h) => (
            <li key={h.id}>
              <div className="kb-hit-head"><SourceChip id={String(h.id)} /> <button className="link" onClick={() => open(h.id)}>{h.title}</button></div>
              <div className="muted small">{h.excerpt}</div>
            </li>
          ))}
          {hits && !hits.length && <li className="muted">No articles or SOPs match. Try another word.</li>}
        </ul>
      )}
    </aside>
  );
}
