// Calls into the Forge resolver. Outside Forge (vite dev and UI tests), a fixture backend answers instead.
// @forge/bridge throws when it loads outside Jira, so it is imported only inside Forge.
const inForge = typeof window !== 'undefined' && !!window.__bridge;
let bridge = null;
let mock = null;
const getBridge = async () => (bridge ||= await import('@forge/bridge'));

export async function call(name, payload = {}) {
  let r;
  if (inForge) r = await (await getBridge()).invoke(name, payload);
  else if (import.meta.env.DEV || import.meta.env.MODE === 'test') { mock ||= (await import('./mock.js')).mockBackend(); r = await mock(name, payload); } else r = { ok: false, error: { message: 'Open Ride-Along from Jira.' } };
  if (!r || r.ok === false) { const e = new Error(r?.error?.message || 'Request failed'); e.code = r?.error?.code || ''; throw e; }
  return r.data;
}

/** Tests: start the next call on a fresh fixture backend (it reads the URL parameters when it starts). */
export function resetMock() { mock = null; }

export async function moduleKey() {
  if (!inForge) return new URLSearchParams(location.search).get('module') || 'ride-along-queue-page';
  const { view } = await getBridge();
  try { view.theme.enable(); } catch { /* theme is optional */ }
  return (await view.getContext()).moduleKey;
}

/** A Jira flag (toast) for a finished action. Outside Forge (dev server, UI tests) it does nothing. */
export async function flag(title, { type = 'success', description } = {}) {
  if (!inForge) return;
  try { (await getBridge()).showFlag({ id: `ra-${Date.now()}`, title, description, type, isAutoDismiss: true }); } catch { /* a flag is a nicety */ }
}

// The Rovo agent the app ships (manifest rovo:agent). Keep agentKey and agentName in step with manifest.yml.
export const ROVO_AGENT = { type: 'forge', agentKey: 'ride-along-coach', agentName: 'Ride-Along Trainer' };
/** True only inside Forge on a site with Rovo turned on. */
export async function rovoEnabled() {
  if (!inForge) return false;
  try { return !!(await (await getBridge()).rovo.isEnabled()); } catch { return false; }
}
export async function openRovo(prompt) { await (await getBridge()).rovo.open({ ...ROVO_AGENT, prompt }); }

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Polling: 1 s, then 2 s, then every 4 s; back to 1 s when the turn changes. No calls while the tab is hidden.
export const POLL = { base: 1000, cap: 4000 };

/** Resolves at once while the page is visible; otherwise when it becomes visible again. */
export function whenVisible(doc = typeof document !== 'undefined' ? document : null) {
  if (!doc || doc.visibilityState !== 'hidden') return Promise.resolve();
  return new Promise((resolve) => {
    const on = () => { if (doc.visibilityState !== 'hidden') { doc.removeEventListener('visibilitychange', on); resolve(); } };
    doc.addEventListener('visibilitychange', on);
  });
}

/**
 * Poll a practice turn until the customer has answered (or the call failed). With grade: true, also wait for the grade.
 * get and wait are for tests. max counts only the time spent waiting while the tab is visible.
 */
export async function waitForTurn(turnId, { every = POLL.base, cap = POLL.cap, max = 240000, grade = false, get = (id) => call('getTurn', { turnId: id }), wait = sleep } = {}) {
  let waited = 0;
  let delay = every;
  let last = null;
  for (;;) {
    await whenVisible();
    const r = await get(turnId);
    const status = r.turn.status;
    if (status !== 'pending' && !(grade && status === 'replied')) return r;
    if (last !== null && status !== last) delay = every; // something changed: look again soon
    last = status;
    if (waited > max) throw new Error('The customer is taking too long. Refresh to check again.');
    await wait(delay);
    waited += delay;
    delay = Math.min(cap, delay * 2);
  }
}
