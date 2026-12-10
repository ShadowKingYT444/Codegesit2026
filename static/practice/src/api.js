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

/** Poll a practice turn until the customer has answered (or the call failed). With grade: true, also wait for the grade. */
export async function waitForTurn(turnId, { every = 1000, max = 240000, grade = false } = {}) {
  const t0 = Date.now();
  for (;;) {
    const r = await call('getTurn', { turnId });
    if (r.turn.status !== 'pending' && !(grade && r.turn.status === 'replied')) return r;
    if (Date.now() - t0 > max) throw new Error('The customer is taking too long. Refresh to check again.');
    await sleep(every);
  }
}
