// Lead settings, stored in Forge KVS. Typed fields, the models in use and today's model calls.
import { useEffect, useState } from 'react';
import { call, ROVO_AGENT } from './api.js';
import { useLoad, useAction, Spinner, ErrorBox, Icon } from './ui.jsx';

export const ADMIN_PATH = 'Atlassian Administration > Apps > AI settings > Rovo MCP server';

/**
 * How to use Ride-Along from Rovo chat or an MCP client. getIntegrationInfo gives the agent, actions and tools;
 * when it fails (older backend), the panel shows the same facts as static text.
 */
export function IntegrationPanel() {
  const info = useLoad(() => call('getIntegrationInfo'));
  if (info.loading && !info.data) return null;
  const d = info.data || {};
  const agent = d.agentName || ROVO_AGENT.agentName;
  const path = String(d.adminPath || ADMIN_PATH).replace(/\s*[—-]\s*turn on.*$/i, '');
  const actions = Array.isArray(d.actions) ? d.actions : [];
  const tools = Array.isArray(d.mcpTools) ? d.mcpTools : [];
  return (
    <section className="panel" aria-labelledby="integrations">
      <h3 id="integrations"><Icon name="plug" /> Use from Rovo or an MCP client</h3>
      <p><strong>In Rovo chat:</strong> pick the agent <strong>{agent}</strong>. Ask it to start a practice ticket, send your reply, or debrief a run.</p>
      <p><strong>From an MCP client:</strong> a site admin opens <span className="path">{path}</span> and turns on the Ride-Along tools.</p>
      {(actions.length > 0 || tools.length > 0) && (
        <dl className="kv small">
          {actions.length > 0 && <><dt>Rovo actions</dt><dd>{actions.map((a) => <code key={a}>{a}</code>)}</dd></>}
          {tools.length > 0 && <><dt>MCP tools</dt><dd>{tools.map((a) => <code key={a}>{a}</code>)}</dd></>}
        </dl>
      )}
    </section>
  );
}

// [key, label, help, type, extra]
const SECTIONS = [
  ['Who and where', [
    ['leadGroup', 'Lead group', 'Members can build tracks and see every trainee. Jira admins are always leads.'],
    ['kbSpaceKey', 'KB space key', 'Confluence space with your KB articles, for KB search and grading.'],
    ['sopLabel', 'SOP label', 'Confluence label that marks SOP pages.'],
    ['sopSpaceKey', 'SOP space key', 'Leave empty to use the KB space.'],
  ]],
  ['AI model and cost', [
    ['model', 'Main model', "Forge LLMs only. For the customer's words and the grade. Leave empty to pick the best available model.", 'text', { placeholder: 'Automatic' }],
    ['fastModel', 'Fast model', 'Forge LLMs only. For the quick checks: which details a reply earns, and whether a fix solved it.', 'text', { placeholder: 'Automatic' }],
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
const READ_ONLY = ['modelsInUse', 'llmCallsToday', 'modelProvider'];

/** Where the model runs (Forge LLMs or a model API with the owner's key) and a one-call connection test. */
function ModelProvider({ provider }) {
  const [result, setResult] = useState(null);
  const test = useAction(async () => setResult(await call('testModel')));
  if (!provider) return null;
  return (
    <div className="stack" style={{ marginTop: 10 }} data-testid="model-provider">
      <span className="small">Model runs on: <strong>{provider.providerLabel}</strong>{provider.host ? <span className="muted"> ({provider.host}, key set by the app owner)</span> : null}</span>
      {provider.error && <span className="small error-text" role="alert">{provider.error}</span>}
      <div className="row">
        <button type="button" onClick={() => test.run()} disabled={test.busy} aria-busy={test.busy}>{test.busy ? 'Testing…' : 'Test the model connection'}</button>
        {result && (result.ok
          ? <span className="small" role="status">Works: {result.model} answered in {(result.ms / 1000).toFixed(1)} s.</span>
          : <span className="small error-text" role="alert">Failed: {result.error}</span>)}
        {test.error && <span className="small error-text" role="alert">{test.error}</span>}
      </div>
    </div>
  );
}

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
        <ModelProvider provider={v.modelProvider} />
      </div>
      <IntegrationPanel />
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
