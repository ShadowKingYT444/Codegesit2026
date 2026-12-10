// Small shared pieces.
import { useEffect, useRef, useState } from 'react';
import { flag, rovoEnabled, openRovo } from './api.js';

export const ERROR_LABEL = {
  wrong_fix: 'Wrong fix', skipped_required_step: 'Skipped required step', asked_known_info: 'Asked for known information',
  unauthorized_promise: 'Promise above the limit', missing_needed_question: 'Missing needed question', leaked_internal: 'Internal leak', tone: 'Tone',
};
const MINOR = ['tone', 'asked_known_info', 'missing_needed_question'];
export const errorMark = (type) => (MINOR.includes(type) ? 'amber' : 'red');
export const STATUS_LABEL = { active: 'In progress', solved: 'Solved', ended: 'Ended', limit: 'Turn limit', breached: 'Breached', held: 'Held', refused: 'Refused a verified user', queued: 'Queued', building: 'Building', ready: 'Ready', failed: 'Failed', skipped: 'Skipped', removed: 'Removed' };
export const MARK_LABEL = { green: 'Good reply', amber: 'One minor issue', red: 'Needs work' };

// Error codes the backend sends that deserve their own words. setting_up: the app is still being installed.
export const RETRY = { setupMs: 10000 };
export function friendlyError(message, code) {
  if (code === 'setting_up') return 'Setting up Ride-Along… this takes about a minute. Trying again automatically.';
  if (code === 'llm_cap') return `Today's AI limit is used up. ${message}`;
  return message;
}

export function useLoad(fn, deps = []) {
  const [state, set] = useState({ loading: true, data: null, error: null, code: '' });
  const reload = async () => {
    set((s) => ({ ...s, loading: true }));
    try { set({ loading: false, data: await fn(), error: null, code: '' }); } catch (e) { set({ loading: false, data: null, error: e.message, code: e.code || '' }); }
  };
  useEffect(() => { reload(); }, deps); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { // while the app is still setting up, try again on a timer
    if (state.code !== 'setting_up') return undefined;
    const t = setTimeout(reload, RETRY.setupMs);
    return () => clearTimeout(t);
  }, [state.code, state.error]); // eslint-disable-line react-hooks/exhaustive-deps
  return { ...state, reload, setData: (d) => set((s) => ({ ...s, data: d })) };
}

/**
 * One button action: busy while it runs, its error kept for display, and a second click while it runs is ignored.
 * success: a flag title shown in Jira when the action finishes (no-op outside Forge).
 */
export function useAction(fn, { success } = {}) {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const running = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const run = async (...args) => {
    if (running.current) return undefined;
    running.current = true; setBusy(true); setError(null);
    try {
      const r = await fnRef.current(...args);
      if (success) flag(typeof success === 'function' ? success(r, ...args) : success);
      return r;
    } catch (e) { setError(friendlyError(e.message || String(e), e.code)); return undefined; } finally { running.current = false; setBusy(false); }
  };
  return { run, busy, error, clearError: () => setError(null) };
}

/** A button that asks inline before it acts (in place of window.confirm). */
export function ConfirmButton({ children, question, confirmLabel, onConfirm, className = '', disabled = false, busy = false }) {
  const [asking, setAsking] = useState(false);
  const yes = useRef(null);
  useEffect(() => { if (asking) yes.current?.focus(); }, [asking]);
  if (!asking) return <button className={className} disabled={disabled || busy} onClick={() => setAsking(true)}>{children}</button>;
  return (
    <span className="confirm-inline" role="group" aria-label={question}>
      <span className="confirm-q">{question}</span>
      <button ref={yes} className={className.includes('danger') ? 'danger' : 'primary'} disabled={busy} aria-busy={busy}
        onClick={async () => { await onConfirm(); setAsking(false); }}>{busy ? 'Working…' : confirmLabel}</button>
      <button className="subtle" disabled={busy} onClick={() => setAsking(false)}>Cancel</button>
    </span>
  );
}

export const Spinner = ({ label = 'Loading' }) => <div className="muted pad" role="status"><span className="spin" aria-hidden /> {label}…</div>;
export const ErrorBox = ({ error, code, onRetry }) => {
  if (!error) return null;
  if (code === 'setting_up') return <div className="info-box" role="status"><span className="spin" aria-hidden /> {friendlyError(error, code)}</div>;
  return <div className="error-box" role="alert">{friendlyError(error, code)}{onRetry && code !== 'llm_cap' && <button className="link" onClick={onRetry}>Try again</button>}</div>;
};
export const Lozenge = ({ tone = 'neutral', children }) => <span className={`lozenge ${tone}`}>{children}</span>;
export const statusTone = (s) => ({ solved: 'good', held: 'good', breached: 'bad', refused: 'bad', ready: 'good', active: 'info', building: 'info', queued: 'info', failed: 'bad', limit: 'warn', skipped: 'warn', removed: 'neutral', ended: 'neutral' }[s] || 'neutral');
export const Mark = ({ mark, label }) => (mark && mark !== 'none' ? <span className={`mark ${mark}`} role="img" aria-label={label || MARK_LABEL[mark] || mark} title={label || MARK_LABEL[mark]} /> : null);
export const pct = (x) => (x == null ? '–' : `${x}%`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const ago = (ms) => { const s = Math.round((Date.now() - ms) / 1000); if (s < 60) return 'just now'; if (s < 3600) return `${Math.round(s / 60)} min ago`; if (s < 86400) return `${Math.round(s / 3600)} h ago`; return `${Math.round(s / 86400)} d ago`; };
export const dollars = (u) => `$${((u.input * 3 + u.output * 15) / 1e6).toFixed(2)}`;

/** Turn a coach reason such as `trains "wrong fix"` into plain words. */
export const reasonText = (r) => {
  const m = /^trains "(.+)"$/.exec(r);
  return m ? `a mistake you repeat: ${m[1]}` : r;
};

export function Clock({ since, stopped }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (stopped) return undefined; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [stopped]);
  const s = Math.max(0, Math.floor(((stopped || now) - since) / 1000));
  const hh = String(Math.floor(s / 3600)).padStart(2, '0'), mm = String(Math.floor((s % 3600) / 60)).padStart(2, '0'), ss = String(s % 60).padStart(2, '0');
  return <span className="clock" title="Time since the customer wrote">{hh}:{mm}:{ss}</span>;
}

/** Split a grade source such as `KB-1: Do not reinstall…` into the article id and the rule text. */
export function parseSource(source) {
  const m = /^((?:KB|SOP)-\d+)\s*[:–-]\s*(.*)$/s.exec(String(source || '').trim());
  if (!m) return null;
  return { id: m[1], text: m[2].trim().replace(/^["“](.*)["”]$/s, '$1') };
}

/**
 * The grade under a reply: for each error, what the trainee wrote beside the rule it broke.
 * onOpenSource(id, text): open a KB article with the rule highlighted (only on the practice screen).
 */
export function GradeLines({ grade, mark, onOpenSource }) {
  if (!grade) return null;
  return (
    <div className={`grade ${mark || ''}`}>
      {grade.errors.length === 0 && <div className="grade-line good"><Mark mark="green" /> <span>{grade.good || 'Good reply.'}</span></div>}
      {grade.errors.map((e) => {
        const src = parseSource(e.source);
        return (
          <div key={e.type} className="grade-line">
            <Mark mark={errorMark(e.type)} label={errorMark(e.type) === 'red' ? 'Serious issue' : 'Minor issue'} />
            <div className="grade-body">
              <strong>{ERROR_LABEL[e.type] || e.type}</strong>
              {e.quote && <div className="grade-pair"><span className="grade-k">You wrote</span><span>“{e.quote}”</span></div>}
              {src ? (
                <div className="grade-pair">
                  <span className="grade-k">
                    {onOpenSource && src.id.startsWith('KB-')
                      ? <button className="chip" onClick={() => onOpenSource(src.id, src.text)} aria-label={`Open ${src.id} in the knowledge base`}>{src.id}</button>
                      : <span className="chip static">{src.id}</span>} says
                  </span>
                  <span>“{src.text}”</span>
                </div>
              ) : e.source && <div className="grade-pair"><span className="grade-k">Source</span><span>{e.source}</span></div>}
            </div>
          </div>
        );
      })}
      {grade.errors.length > 0 && grade.good && <div className="grade-line muted">Good: {grade.good}</div>}
    </div>
  );
}

/** A lead marked this grade as wrong; it no longer counts in stats. onUndo: leads can take the override back. */
export function Overridden({ note, onUndo, busy }) {
  return (
    <div className="overridden small">
      <Lozenge tone="info">Overridden by lead</Lozenge>
      <span>{note ? `“${note}”` : 'No note.'} This grade no longer counts.</span>
      {onUndo && <button className="link small" disabled={busy} onClick={onUndo}>Undo override</button>}
    </div>
  );
}

/** A finished reply in a graded run whose grade could not be made (the grade call failed). Neutral, never green. */
export const gradeMissing = (t) => t.status === 'done' && !t.grade;
export const GradeMissing = () => <div className="grade missing"><div className="grade-line muted">Grade not available for this reply.</div></div>;

/** Opens the Ride-Along Trainer agent in Rovo chat with a starter prompt. Hidden when Rovo is off and outside Forge. */
export function RovoButton({ label, prompt }) {
  const [on, setOn] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => { let live = true; rovoEnabled().then((x) => live && setOn(x)); return () => { live = false; }; }, []);
  if (!on) return null;
  return <>{' '}<button className="rovo" onClick={() => openRovo(prompt).catch((e) => setErr(e.message))}><span aria-hidden>✦</span> {label}</button>{err && <span className="error-text small"> {err}</span>}</>;
}

// Red Caller security drills: social-engineering callers mixed with genuine employees.
export const SECURITY_PACK = 'security';
/** A security drill track or pack. packId may be missing on older views, so the name is a fallback. */
export const isSecurityTrack = (t) => t?.packId === SECURITY_PACK || /red caller/i.test(t?.name || '');
export const SecurityBadge = () => <span className="sec-badge"><span aria-hidden>⛨</span> Security drill</span>;

export function Empty({ title, children }) {
  return <div className="empty"><div className="empty-title">{title}</div><div className="muted">{children}</div></div>;
}
