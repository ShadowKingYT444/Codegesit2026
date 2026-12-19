// Which Forge LLM model to use. Order: the lead's setting -> the first available model of a preferred list
// (from @forge/llm list(), when it works) -> a fixed fallback.
// Strong model: the customer's words (speak) and the grade. Fast model: reveal-select and the solved check.
// Model ids from https://developer.atlassian.com/platform/forge/runtime-reference/forge-llms-models/ (read 2026-12-10).
export const FALLBACK_MODEL = 'claude-sonnet-4-6';
export const PREFERRED_STRONG = ['claude-sonnet-5-5', 'claude-sonnet-5', 'claude-sonnet-4-6'];
// The evals (fact selection, solved check, Red Caller) ran on the strong model, so by default the fast path uses it too.
// A lead opts in to a cheaper model with the fastChecks setting (first available of FAST_CANDIDATES) or a fastModel id.
export const PREFERRED_FAST = [];
export const FAST_CANDIDATES = ['claude-haiku-5-5', 'claude-haiku-4-5-20251001'];

/**
 * settings: {model, fastModel, fastChecks}; available: array of active model ids, or null when the list is unknown.
 * Returns {strong, fast}. Without an opt-in, or without a list, the fast checks use the strong model (never a guessed id).
 */
export function pickModels(settings = {}, available = null) {
  const has = (m) => Array.isArray(available) && available.includes(m);
  const strong = settings.model || PREFERRED_STRONG.find(has) || FALLBACK_MODEL;
  const preferred = settings.fastChecks ? [...PREFERRED_FAST, ...FAST_CANDIDATES] : PREFERRED_FAST;
  const fast = settings.fastModel || preferred.find(has) || strong;
  return { strong, fast };
}

/** Active model ids from a @forge/llm list() response ({models: [{model, status}]}). */
export function activeModels(listResponse) {
  return (listResponse?.models || []).filter((m) => m && m.model && m.status !== 'deprecated').map((m) => m.model);
}

/** Cache list() for a while; a failed list is not cached for long, so a transient error does not stick. */
export function modelLister(list, { ttlMs = 10 * 60 * 1000, now = () => Date.now() } = {}) {
  let cache = null;
  return async () => {
    if (cache && now() < cache.until) return cache.ids;
    let ids = null;
    try { if (typeof list === 'function') ids = activeModels(await list()); } catch { ids = null; }
    if (ids && !ids.length) ids = null;
    cache = { ids, until: now() + (ids ? ttlMs : 30 * 1000) };
    return ids;
  };
}
