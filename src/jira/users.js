// Users: lead check, display names and user search. Forge-free: the Jira request functions are injected.
// jiraApp / jiraUser: (path, opts) -> fetch Response, as the app / as the user (null outside a user context).
const ADMIN_PERMS = ['ADMINISTER', 'SYSTEM_ADMIN'];
const JSON_HDR = { Accept: 'application/json' };

/**
 * Who is a Ride-Along lead: the app installer, a member of the lead group, or a Jira admin.
 * The admin check asks Jira as the app (POST /rest/api/3/permissions/check for the account), then as the user
 * (mypermissions) when a user context exists. A "no" is cached for this invocation only when every check gave a
 * real answer; a "no" caused by an error is never cached, and its reason is shown to the user.
 */
export function makeUsers(settings, { userContext, jiraApp, jiraUser }) {
  const cache = new Map();
  async function check(accountId) {
    const { leadGroup } = await settings.get();
    const errors = [];
    try { if (accountId && (await settings.getInstaller()) === accountId) return { lead: true, how: 'installer' }; } catch { /* KVS hiccup: other checks still run */ }
    try {
      const r = await jiraApp(`/rest/api/3/user/groups?accountId=${encodeURIComponent(accountId)}`, { headers: JSON_HDR });
      if (r.ok) { if ((await r.json()).some((g) => g.name === leadGroup)) return { lead: true, how: 'group' }; } else errors.push(`group check: Jira ${r.status}`);
    } catch (e) { errors.push(`group check: ${e.message || 'failed'}`); }
    let adminAnswered = false;
    try {
      const r = await jiraApp('/rest/api/3/permissions/check', { method: 'POST', headers: { ...JSON_HDR, 'Content-Type': 'application/json' }, body: JSON.stringify({ accountId, globalPermissions: ADMIN_PERMS }) });
      if (r.ok) {
        adminAnswered = true;
        if (((await r.json()).globalPermissions || []).some((p) => ADMIN_PERMS.includes(p))) return { lead: true, how: 'admin' };
      } else errors.push(`admin check as app: Jira ${r.status}`);
    } catch (e) { errors.push(`admin check as app: ${e.message || 'failed'}`); }
    if (userContext && jiraUser) {
      try {
        const r = await jiraUser(`/rest/api/3/mypermissions?permissions=${ADMIN_PERMS.join(',')}`, { headers: JSON_HDR });
        if (r.ok) {
          adminAnswered = true;
          const p = (await r.json()).permissions || {};
          if (ADMIN_PERMS.some((k) => p[k]?.havePermission)) return { lead: true, how: 'admin' };
        } else errors.push(`admin check as you: Jira ${r.status}`);
      } catch (e) { errors.push(`admin check as you: ${e.message || 'failed'}`); }
    }
    const definitive = adminAnswered && !errors.some((x) => x.startsWith('group'));
    const reason = definitive || adminAnswered
      ? `Leads are Jira admins, the person who installed Ride-Along, or members of the "${leadGroup}" group.`
      : `Ride-Along could not check your Jira permissions just now (${errors.join('; ')}). Try again, or ask a Jira admin to add you to the "${leadGroup}" group.`;
    return { lead: false, reason, definitive };
  }
  const result = async (accountId) => {
    if (!accountId) return { lead: false, reason: 'No user.', definitive: true };
    if (cache.has(accountId)) return cache.get(accountId);
    const r = await check(accountId);
    if (r.lead || r.definitive) cache.set(accountId, r);
    return r;
  };
  return {
    isLead: async (accountId) => (await result(accountId)).lead,
    leadReason: async (accountId) => { const r = await result(accountId); return r.lead ? '' : r.reason; },
    async names(ids) {
      const out = {};
      for (let i = 0; i < ids.length; i += 50) {
        const chunk = ids.slice(i, i + 50);
        const qs = chunk.map((a) => `accountId=${encodeURIComponent(a)}`).join('&');
        try {
          const r = await jiraApp(`/rest/api/3/user/bulk?maxResults=50&${qs}`, { headers: JSON_HDR });
          if (r.ok) for (const u of (await r.json()).values || []) out[u.accountId] = u.displayName;
        } catch { /* names are cosmetic */ }
      }
      return out;
    },
    async search(q) {
      if (!jiraUser) return [];
      const r = await jiraUser(`/rest/api/3/user/search?query=${encodeURIComponent(String(q || ''))}&maxResults=10`, { headers: JSON_HDR });
      if (!r.ok) return [];
      return (await r.json()).filter((u) => u.accountType === 'atlassian' && u.active !== false).map((u) => ({ accountId: u.accountId, displayName: u.displayName }));
    },
  };
}
