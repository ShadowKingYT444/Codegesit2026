// Settings and the personal-data maps live in Forge KVS. The maps use secret storage and are never sent to the UI.
export const DEFAULTS = {
  leadGroup: 'ride-along-leads',   // members can build tracks and see every trainee
  kbSpaceKey: '',                  // Confluence space with KB articles (empty: KB search off for JSM tracks)
  sopLabel: 'sop',                 // Confluence label that marks SOP pages
  sopSpaceKey: '',                 // space for SOP pages (empty: same as KB space)
  model: '',                       // Forge LLM model id for the customer's words and the grade (empty: best available)
  fastModel: '',                   // model for the quick checks: which facts a reply earns, is it solved (empty: see fastChecks)
  fastChecks: false,               // opt in: quick checks on a cheaper available model (default: the strong, evaluated model)
  llmDailyCap: 400,                // model calls per site per day (UTC); Forge LLM use is billed to the app owner
  selfServeDemo: true,             // anyone may start the IT desk demo track (fictional tickets, no model cost to build)
  turnLimit: 12,                   // a run ends after this many trainee replies
  retentionDays: 180,              // practice runs older than this are deleted
  sensitiveTypes: [],              // extra request types to exclude unless a lead allows them
  keepTerms: [],                   // words the cleaning step must never replace (product names, system names)
  maxCasesPerTrack: 30,
};

export function makeSettings(kv) {
  return {
    async get() { return { ...DEFAULTS, ...((await kv.get('settings')) || {}) }; },
    async save(patch) {
      const cur = { ...DEFAULTS, ...((await kv.get('settings')) || {}) };
      const next = { ...cur };
      for (const k of Object.keys(DEFAULTS)) if (k in patch) next[k] = patch[k];
      next.turnLimit = Math.max(3, Math.min(30, Number(next.turnLimit) || DEFAULTS.turnLimit));
      next.retentionDays = Math.max(7, Math.min(3650, Number(next.retentionDays) || DEFAULTS.retentionDays));
      next.llmDailyCap = Math.max(10, Math.min(100000, Number(next.llmDailyCap) || DEFAULTS.llmDailyCap));
      next.selfServeDemo = next.selfServeDemo !== false && next.selfServeDemo !== 'false';
      next.fastChecks = next.fastChecks === true || next.fastChecks === 'true';
      for (const k of ['model', 'fastModel']) next[k] = String(next[k] || '').trim().slice(0, 80);
      next.maxCasesPerTrack = Math.max(1, Math.min(100, Number(next.maxCasesPerTrack) || DEFAULTS.maxCasesPerTrack));
      for (const k of ['sensitiveTypes', 'keepTerms']) if (!Array.isArray(next[k])) next[k] = String(next[k] || '').split(',').map((s) => s.trim()).filter(Boolean);
      await kv.set('settings', next);
      return next;
    },
    // The real -> fake personal-data map is no longer stored (data minimisation). deletePiiMap removes maps that
    // older builds stored.
    deletePiiMap: (caseId) => kv.deleteSecret(`pii-${caseId}`),
    getInstaller: async () => (await kv.get('installer')) || null,
    setInstaller: (accountId) => kv.set('installer', accountId),
  };
}

/** In-memory stand-in for @forge/kvs, for tests and the local demo. */
export function memoryKv() {
  const m = new Map(), s = new Map();
  return {
    get: async (k) => m.get(k), set: async (k, v) => { m.set(k, v); }, delete: async (k) => { m.delete(k); },
    getSecret: async (k) => s.get(k), setSecret: async (k, v) => { s.set(k, v); }, deleteSecret: async (k) => { s.delete(k); },
    _secrets: s,
  };
}
