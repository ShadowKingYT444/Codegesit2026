// Custom UI resolver: every call the practice screen and the lead pages make.
// makeResolver is a named export of @forge/resolver: no default-import interop (see forge.js).
import { makeResolver } from '@forge/resolver';
import { forgeService, schema } from '../forge.js';
import { AppError } from '../service.js';
import { integrationInfo } from '../integration.js';

/** A short, safe reason for an unexpected error: Atlassian API status codes and model errors, never stack traces or bodies. */
export function publicReason(e) {
  const msg = String(e?.message || '');
  const api = msg.match(/^(Jira|Confluence|JSM) (\d{3}) on (\/[\w/.-]*)/);
  if (api) return `${api[1]} answered ${api[2]}${api[2] === '401' || api[2] === '403' ? ' (the app or you may lack access)' : ''}.`;
  if (e?.name === 'ProviderError') return e.message; // written by engine/provider.js for people; never holds the key
  const status = Number(e?.status || e?.statusCode || 0);
  if (status === 429) return 'Atlassian is rate limiting the app. Wait a minute and try again.';
  if (e?.name === 'ForgeLlmAPIError' || /forge.?llm|model/i.test(msg)) return `The AI model call failed${status ? ` (${status})` : ''}. Try again.`;
  if (status >= 400) return `An Atlassian API call failed (${status}).`;
  return '';
}

/** How long the resolver's send waits for the customer's answer before it hands the turn to the queue (25 s limit). */
export const RESOLVER_INLINE_MS = 18 * 1000;

// name -> (service, accountId, payload) => result
const CALLS = {
  context: (s, a) => s.context(a),
  home: (s, a) => s.home(a),
  startRun: (s, a, p) => s.startRun(a, p.caseId),
  previewCase: (s, a, p) => s.startRun(a, p.caseId, { kind: 'preview' }),
  getRun: (s, a, p) => s.runView(a, p.runId),
  // the turn runs in this call for up to RESOLVER_INLINE_MS (the resolver limit is 25 s), then the queue finishes it
  send: (s, a, p) => s.send(a, p.runId, p.text, { inline: { waitMs: RESOLVER_INLINE_MS } }),
  getTurn: (s, a, p) => s.getTurn(a, p.turnId),
  endRun: (s, a, p) => s.endRun(a, p.runId),
  debrief: (s, a, p) => s.debrief(a, p.runId),
  searchKb: (s, a, p) => s.searchKb(a, p.runId, p.q),
  kbArticle: (s, a, p) => s.kbArticle(a, p.runId, p.id),
  myStats: (s, a) => s.traineeStats(a, a),
  listTracks: (s, a) => s.listTracks(a),
  previewJql: (s, a, p) => s.previewJql(a, p.jql),
  createTrack: (s, a, p) => s.createTrack(a, p),
  deleteTrack: (s, a, p) => s.deleteTrack(a, p.trackId),
  trackDetail: (s, a, p) => s.trackDetail(a, p.trackId),
  caseDetail: (s, a, p) => s.caseDetail(a, p.caseId),
  setCaseStatus: (s, a, p) => s.setCaseStatus(a, p.caseId, p.status),
  retryCase: (s, a, p) => s.retryCase(a, p.caseId),
  searchUsers: (s, a, p) => s.searchUsers(a, p.q),
  assign: (s, a, p) => s.assign(a, p.trackId, p.accountIds),
  unassign: (s, a, p) => s.unassign(a, p.trackId, p.accountId),
  dashboard: (s, a) => s.dashboard(a),
  traineeStats: (s, a, p) => s.traineeStats(a, p.accountId),
  confirmReady: (s, a, p) => s.confirmReady(a, p.accountId, p.trackId),
  overrideGrade: (s, a, p) => s.overrideGrade(a, p.turnId, p.note),
  clearOverride: (s, a, p) => s.clearOverride(a, p.turnId),
  startDemo: (s, a) => s.startDemo(a),
  loadSampleTeam: (s, a) => s.loadSampleTeam(a),
  removeSampleTeam: (s, a) => s.removeSampleTeam(a),
  getSettings: (s, a) => s.getSettings(a),
  saveSettings: (s, a, p) => s.saveSettings(a, p.settings),
  testModel: (s, a) => s.testModel(a),
  // the "Use from Rovo / MCP" panel: {agentName, actions, mcpTools, adminPath}; no secrets, no lead check
  getIntegrationInfo: () => integrationInfo(),
};

const handlers = {};
for (const [name, fn] of Object.entries(CALLS)) {
  handlers[name] = async ({ payload, context }) => {
    try {
      const s = await forgeService({ userContext: true });
      return { ok: true, data: await fn(s, context.accountId, payload || {}) };
    } catch (e) {
      if (e instanceof AppError) return { ok: false, error: { code: e.code, message: e.message } };
      console.error(`resolver ${name} failed`, e);
      // a missing table means the stored schema version is wrong: re-check (and queue a migration) next time
      if (await schema.noteError(e).catch(() => false)) return { ok: false, error: { code: 'setting_up', message: 'Ride-Along is finishing its setup on this site. Try again in a minute.' } };
      const why = publicReason(e);
      return { ok: false, error: { code: 'internal', message: why ? `Something went wrong: ${why}` : 'Something went wrong. Try again.' } };
    }
  };
}

export const handler = makeResolver(handlers);
