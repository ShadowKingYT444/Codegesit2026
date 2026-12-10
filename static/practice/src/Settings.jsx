// Lead settings, stored in Forge KVS. Typed fields, the models in use and today's model calls.
import { useEffect, useState } from 'react';
import { call } from './api.js';
import { useLoad, useAction, Spinner, ErrorBox } from './ui.jsx';

// [key, label, help, type, extra]
const SECTIONS = [
  ['Who and where', [
    ['leadGroup', 'Lead group', 'Members can build tracks and see every trainee. Jira admins are always leads.'],
    ['kbSpaceKey', 'KB space key', 'Confluence space with your KB articles, for KB search and grading.'],
    ['sopLabel', 'SOP label', 'Confluence label that marks SOP pages.'],
    ['sopSpaceKey', 'SOP space key', 'Leave empty to use the KB space.'],
  ]],
  ['AI model and cost', [
    ['model', 'Main model', "For the customer's words and the grade. Leave empty to pick the best available model.", 'text', { placeholder: 'Automatic' }],
    ['fastModel', 'Fast model', 'For the quick checks: which details a reply earns, and whether a fix solved it.', 'text', { placeholder: 'Automatic' }],
    ['llmDailyCap', 'Daily model call limit', 'Model calls per site per day (UTC). Forge LLM use is billed to the app owner.', 'number', { min: 10, max: 100000 }],
  ]],
  ['Practice', [
    ['selfServeDemo', 'Anyone can start the demo ticket', 'Fictional IT desk tickets. Building them costs no model calls.', 'checkbox'],
    ['turnLimit', 'Turn limit', 'A run ends after this many trainee replies.', 'number', { min: 3, max: 30 }],
    ['retentionDays', 'Keep practice runs (days)', 'Older runs are deleted every day.', 'number', { min: 7, max: 3650 }],
    ['maxCasesPerTrack', 'Max cases per track', 'Each case costs a few model calls to build.', 'number', { min: 1, max: 100 }],
    ['sensitiveTypes', 'Extra sensitive request types', 'Comma separated. Excluded unless a lead allows them for a track.'],
    ['keepTerms', 'Never replace these terms', 'Comma separated product or system names the cleaning step must keep.'],
  ]],
];
const READ_ONLY = ['modelsInUse', 'llmCallsToday'];

export default function Settings() {
  const s = useLoad(() => call('getSettings'));
  const [form, setForm] = useState(null);
  const [saved, setSaved] = useState(false);
  const save = useAction(async (v) => {
    const body = Object.fromEntries(Object.entries(v).filter(([k]) => !READ_ONLY.includes(k)));
    const r = await call('saveSettings', { settings: body });
    setForm({ ...v, ...r }); setSaved(true);
  }, { success: 'Settings saved' });
  useEffect(() => { if (!saved) return undefined; const t = setTimeout(() => setSaved(false), 4000); return () => clearTimeout(t); }, [saved]);
  if (s.loading && !s.data) return <Spinner />;
  if (s.error) return <ErrorBox error={s.error} code={s.code} onRetry={s.reload} />;
  const v = form || s.data;
  const set = (k, val) => { setSaved(false); setForm({ ...v, [k]: val }); };
  const used = v.llmCallsToday ?? null;
  return (
    <div className="stack narrow">
      <h1>Settings</h1>
      <div className="panel">
        <h3>Model use today</h3>
        <div className="row stat-row">
          <span><strong>{used ?? '–'}</strong> <span className="muted">of {v.llmDailyCap} model calls</span></span>
          {v.modelsInUse && <span className="muted small">In use: {v.modelsInUse.strong}{v.modelsInUse.fast && v.modelsInUse.fast !== v.modelsInUse.strong ? ` (main), ${v.modelsInUse.fast} (fast)` : ' for every step'}</span>}
        </div>
        {used != null && v.llmDailyCap ? <div className="progress" aria-hidden><div style={{ width: `${Math.min(100, Math.round((100 * used) / v.llmDailyCap))}%` }} /></div> : null}
      </div>
      <form className="panel form" onSubmit={(e) => { e.preventDefault(); save.run(v); }}>
        {SECTIONS.map(([title, fields]) => (
          <fieldset key={title}>
            <legend className="legend">{title}</legend>
            {fields.map(([k, label, help, type = 'text', extra = {}]) => (type === 'checkbox' ? (
              <label key={k} className="check">
                <input type="checkbox" checked={v[k] !== false} onChange={(e) => set(k, e.target.checked)} aria-describedby={`${k}-help`} />
                {label}
                <span id={`${k}-help`} className="muted small"> · {help}</span>
              </label>
            ) : (
              <label key={k}>{label}
                <input type={type} {...extra} value={Array.isArray(v[k]) ? v[k].join(', ') : v[k] ?? ''} aria-describedby={`${k}-help`}
                  onChange={(e) => set(k, type === 'number' ? (e.target.value === '' ? '' : Number(e.target.value)) : e.target.value)} />
                <span id={`${k}-help`} className="muted small">{help}</span>
              </label>
            )))}
          </fieldset>
        ))}
        <ErrorBox error={save.error} />
        <div className="row">
          <button type="submit" className="primary" disabled={save.busy} aria-busy={save.busy}>{save.busy ? 'Saving…' : 'Save settings'}</button>
          <span role="status" className="saved-flag">{saved ? 'Saved.' : ''}</span>
        </div>
      </form>
    </div>
  );
}
