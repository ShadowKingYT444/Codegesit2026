// Ride-Along shell: tabs, a small navigation stack and the practice banner.
import { useEffect, useState } from 'react';
import { call, moduleKey } from './api.js';
import { Spinner, ErrorBox, RETRY, Icon } from './ui.jsx';
import Home from './Home.jsx';
import Run from './Run.jsx';
import Debrief from './Debrief.jsx';
import Tracks from './Tracks.jsx';
import Track from './Track.jsx';
import Case from './Case.jsx';
import Team, { Trainee } from './Team.jsx';
import Settings from './Settings.jsx';

const TABS = [
  { id: 'home', label: 'Practice', lead: false },
  { id: 'tracks', label: 'Tracks', lead: true },
  { id: 'team', label: 'Team', lead: true },
  { id: 'settings', label: 'Settings', lead: true },
];
const TAB_OF = { home: 'home', run: 'home', debrief: 'home', tracks: 'tracks', track: 'tracks', case: 'tracks', preview: 'tracks', team: 'team', trainee: 'team', settings: 'settings' };

export default function App() {
  const [ctx, setCtx] = useState(null);
  const [err, setErr] = useState(null);
  const [stack, setStack] = useState([]);
  const [leadPage, setLeadPage] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let timer;
    (async () => {
      try {
        const [c, mk] = await Promise.all([call('context'), moduleKey()]);
        setErr(null);
        setCtx(c);
        setStack([{ name: mk === 'ride-along-lead-page' && c.isLead ? 'team' : 'home', params: {} }]);
        setLeadPage(mk === 'ride-along-lead-page');
      } catch (e) {
        setErr(e);
        if (e.code === 'setting_up') timer = setTimeout(() => setAttempt((n) => n + 1), RETRY.setupMs);
      }
    })();
    return () => clearTimeout(timer);
  }, [attempt]);
  if (err) return <div className="app"><ErrorBox error={err.message} code={err.code} onRetry={() => setAttempt((n) => n + 1)} /></div>;
  if (!ctx || !stack.length) return <div className="app"><Spinner label="Starting Ride-Along" /></div>;

  const cur = stack[stack.length - 1];
  const go = (name, params = {}) => {
    if (name === 'back') { setStack((s) => (s.length > 1 ? s.slice(0, -1) : s)); return; }
    if (TABS.some((t) => t.id === name)) { setStack([{ name, params }]); return; }
    setStack((s) => [...s, { name, params }]);
  };
  const p = cur.params;
  let view;
  switch (cur.name) {
    case 'run': view = <Run key={p.runId} runId={p.runId} go={go} security={!!p.security} />; break;
    case 'preview': view = <Run key={p.runId} runId={p.runId} go={go} preview />; break;
    case 'debrief': view = <Debrief runId={p.runId} go={go} lead={!!p.lead} />; break;
    case 'tracks': view = <Tracks go={go} ctx={ctx} />; break;
    case 'track': view = <Track trackId={p.trackId} go={go} />; break;
    case 'case': view = <Case caseId={p.caseId} go={go} />; break;
    case 'team': view = <Team go={go} />; break;
    case 'trainee': view = <Trainee accountId={p.accountId} name={p.name} go={go} />; break;
    case 'settings': view = <Settings />; break;
    default: view = <Home go={go} ctx={ctx} />;
  }
  return (
    <div className="app">
      <nav className="topbar" aria-label="Ride-Along">
        <div className="brand"><Icon name="logo" size={18} className="logo" /> Ride-Along</div>
        <ul className="tabs">
          {TABS.filter((t) => !t.lead || ctx.isLead).map((t) => (
            <li key={t.id}><button aria-current={TAB_OF[cur.name] === t.id ? 'page' : undefined} className={`tab ${TAB_OF[cur.name] === t.id ? 'on' : ''}`} onClick={() => go(t.id)}>{t.label}</button></li>
          ))}
        </ul>
      </nav>
      <div className="content">
        {leadPage && !ctx.isLead && (
          <div className="info-box notice" role="note">
            <div><strong>The lead pages are for Ride-Along leads.</strong> {ctx.leadReason || 'Your account is not a Ride-Along lead on this site.'} You can still practise here.</div>
          </div>
        )}
        {view}
      </div>
    </div>
  );
}
