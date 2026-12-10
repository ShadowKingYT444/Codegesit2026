// Read KB articles and SOP pages from Confluence. Page ids become KB ids of the form PAGE-<id>.
import { storageToText } from './adf.js';

export function makeConfluence(request) {
  const getJson = async (path) => {
    const r = await request(path, { headers: { Accept: 'application/json' } });
    if (!r.ok) throw new Error(`Confluence ${r.status} on ${path.split('?')[0]}`);
    return r.json();
  };
  const spaceIds = new Map();
  const spaceIdOf = async (key) => {
    if (!spaceIds.has(key)) {
      const r = await getJson(`/wiki/api/v2/spaces?keys=${encodeURIComponent(key)}&limit=1`);
      spaceIds.set(key, r.results?.[0]?.id ? String(r.results[0].id) : null);
    }
    return spaceIds.get(key);
  };
  /** One page. With spaceKey, the page must be in that space, or this throws (no reading pages outside the KB space). */
  const page = async (id, { spaceKey = '' } = {}) => {
    const p = await getJson(`/wiki/api/v2/pages/${encodeURIComponent(id)}?body-format=storage`);
    if (spaceKey) {
      const want = await spaceIdOf(spaceKey);
      if (!want || String(p.spaceId) !== want) throw new Error('Confluence page is outside the KB space');
    }
    return { id: `PAGE-${p.id}`, title: p.title, body: storageToText(p.body?.storage?.value).slice(0, 6000) };
  };
  const cqlIds = async (cql, limit) => {
    const r = await getJson(`/wiki/rest/api/search?cql=${encodeURIComponent(cql)}&limit=${limit}`);
    return (r.results || []).map((x) => ({ id: x.content?.id, title: x.content?.title || x.title, excerpt: storageToText(x.excerpt || '') })).filter((x) => x.id);
  };
  const quote = (s) => String(s).replace(/["\\]/g, ' ');
  return {
    page,
    async pages(ids) { const out = []; for (const id of ids) { try { out.push(await page(String(id).replace(/^PAGE-/, ''))); } catch { /* page gone or no access */ } } return out; },
    async sops({ label = 'sop', spaceKey = '' } = {}) {
      const ids = await cqlIds(`type=page AND label="${quote(label)}"${spaceKey ? ` AND space="${quote(spaceKey)}"` : ''}`, 25);
      return this.pages(ids.map((x) => x.id));
    },
    /** Which of these PAGE-<id> pages the caller can see (one CQL search; as the user, Confluence leaves out pages they cannot read). */
    async visibleIds(ids) {
      const nums = [...new Set((ids || []).map((id) => String(id).replace(/^PAGE-/i, '')).filter((x) => /^\d+$/.test(x)))].slice(0, 100);
      if (!nums.length) return new Set();
      const found = await cqlIds(`type=page AND id in (${nums.join(',')})`, nums.length);
      return new Set(found.map((x) => `PAGE-${x.id}`));
    },
    /** KB search: [{id, title, excerpt}] (no bodies). */
    async search(text, { spaceKey = '', limit = 5 } = {}) {
      const words = String(text).replace(/[^\p{L}\p{N}\s.-]/gu, ' ').trim().split(/\s+/).slice(0, 12).join(' ');
      if (!words) return [];
      const ids = await cqlIds(`type=page AND siteSearch ~ "${quote(words)}"${spaceKey ? ` AND space="${quote(spaceKey)}"` : ''}`, limit);
      return ids.map((x) => ({ id: `PAGE-${x.id}`, title: x.title, excerpt: x.excerpt }));
    },
  };
}
