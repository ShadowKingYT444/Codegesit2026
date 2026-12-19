// Read solved Jira Service Management requests and turn each into a canonical ticket:
//   {key, request_type, summary, created, customer:{name}, thread:[{from, author, public, body, date}], resolution, kb_used}
// Customer messages are the description and comments by the reporter. Comments come from the platform API
// (/rest/api/3/issue/{key}/comment): as the app, servicedeskapi leaves internal comments out, and the internal
// notes often hold the real fix. jsdPublic: false (or the sd.public.comment property) marks an internal comment. Seeded demo data may mark lines with [customer] or [resolution] (see scripts/seed-demo-site.mjs).
import { adfToText, cleanText } from './adf.js';

const CUSTOMER_TAG = /^\s*\[customer\]\s*/i;
const RESOLUTION_TAG = /^\s*(\[resolution\]|resolution:)\s*/i;

/** requester: a function (path, opts) -> fetch Response, e.g. (p, o) => api.asApp().requestJira(route`...`, o). */
export function makeJsm(request) {
  const getJson = async (path, opts) => {
    const r = await request(path, opts);
    if (!r.ok) throw new Error(`Jira ${r.status} on ${path.split('?')[0]}: ${(await r.text()).slice(0, 200)}`);
    return r.json();
  };

  return {
    /** Issue keys for a JQL query, newest first, up to max. */
    async searchKeys(jql, max = 30) {
      const keys = [];
      let nextPageToken;
      while (keys.length < max) {
        const body = { jql, maxResults: Math.min(100, max - keys.length), fields: ['summary'], ...(nextPageToken ? { nextPageToken } : {}) };
        const r = await getJson('/rest/api/3/search/jql', { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
        for (const i of r.issues || []) keys.push({ key: i.key, summary: i.fields?.summary || '' });
        if (!r.nextPageToken || !(r.issues || []).length) break;
        nextPageToken = r.nextPageToken;
      }
      return keys.slice(0, max);
    },

    async loadTicket(key) {
      const issue = await getJson(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=summary,description,resolution,reporter,created,status,issuetype`);
      let req = null;
      try { req = await getJson(`/rest/servicedeskapi/request/${encodeURIComponent(key)}?expand=requestType`); } catch { /* not a JSM request */ }
      const comments = [];
      for (let start = 0; start < 5000; start += 100) {
        const page = await getJson(`/rest/api/3/issue/${encodeURIComponent(key)}/comment?startAt=${start}&maxResults=100&orderBy=created&expand=properties`);
        const got = page.comments || [];
        comments.push(...got.map(fromIssueComment));
        if (!got.length || start + got.length >= Number(page.total ?? 0)) break;
      }
      let links = [];
      try { links = await getJson(`/rest/api/3/issue/${encodeURIComponent(key)}/remotelink`); } catch { links = []; }
      return toTicket({ issue, req, comments, links });
    },
  };
}

/** A platform comment ({body: ADF, jsdPublic, properties, author, created}) in the shape toTicket reads. */
export function fromIssueComment(c) {
  const prop = (c.properties || []).find((p) => p.key === 'sd.public.comment');
  const internal = c.jsdPublic === false || prop?.value?.internal === true || prop?.value?.internal === 'true';
  return { body: c.body, public: !internal, author: c.author, created: c.created };
}

/** Pure conversion, kept separate so it is unit-tested with recorded API shapes. */
export function toTicket({ issue, req, comments, links }) {
  const f = issue.fields || {};
  const reporterId = req?.reporter?.accountId || f.reporter?.accountId;
  const reporterName = req?.reporter?.displayName || f.reporter?.displayName || 'Customer';
  const thread = [];
  const opening = cleanText(adfToText(f.description)) || cleanText(f.summary);
  thread.push({ from: 'customer', author: reporterName, public: true, body: opening, date: f.created });
  let resolutionNote = '';
  const textOf = (c) => cleanText(typeof c.body === 'string' ? c.body : adfToText(c.body));
  // Seeded demo data is posted by one account, so it marks customer lines with [customer]. When any line is tagged,
  // only tagged lines count as the customer's.
  const tagMode = comments.some((c) => CUSTOMER_TAG.test(textOf(c)));
  for (const c of comments) {
    let body = textOf(c);
    if (!body) continue;
    if (RESOLUTION_TAG.test(body)) { resolutionNote = body.replace(RESOLUTION_TAG, ''); if (c.public === false) continue; }
    const tagged = CUSTOMER_TAG.test(body);
    if (tagged) body = body.replace(CUSTOMER_TAG, '');
    const isCustomer = tagMode ? tagged : !!(c.author?.accountId && c.author.accountId === reporterId && c.public !== false);
    thread.push({ from: isCustomer ? 'customer' : 'agent', author: isCustomer ? reporterName : (c.author?.displayName || 'Agent'), public: c.public !== false, body, date: c.created?.iso8601 || c.created });
  }
  const agentMsgs = thread.filter((m) => m.from === 'agent');
  const resolutionName = f.resolution?.name || '';
  const fallback = agentMsgs.slice(-2).map((m) => m.body).join(' ');
  const resolution = cleanText(resolutionNote || [resolutionName && resolutionName !== 'Done' ? `${resolutionName}.` : '', fallback].filter(Boolean).join(' '));
  // Confluence page links: /wiki/spaces/KB/pages/123/Title and /wiki/pages/viewpage.action?pageId=123
  const pageId = (url) => String(url || '').match(/\/pages\/(\d+)/)?.[1] || String(url || '').match(/[?&]pageId=(\d+)/)?.[1];
  const kb_used = (links || []).map((l) => pageId(l.object?.url)).filter(Boolean).map((id) => `PAGE-${id}`);
  return {
    key: issue.key,
    request_type: req?.requestType?.name || f.issuetype?.name || 'General',
    summary: cleanText(f.summary),
    created: f.created,
    customer: { name: reporterName },
    thread,
    resolution,
    kb_used: [...new Set(kb_used)],
  };
}
