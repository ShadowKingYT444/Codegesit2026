// Schema setup without DDL on user requests. Forge allows 25 DDL requests per minute per install, and a cold start
// that runs the migration runner (2 DDL calls even when nothing is new) can time out the first page.
//
// - Background (install/upgrade trigger -> migrate consumer, or any consumer/scheduled job): migrate() runs the
//   idempotent migrations with retries, then stores SCHEMA_VERSION in KVS.
// - Requests (resolver, Rovo actions): ensure() reads the version from KVS once per warm instance. If it is behind,
//   it queues a migration (at most one every 2 minutes) and throws AppError('setting_up'), which the UI shows as
//   "Setting up... about a minute". This is also the fallback when no lifecycle event fired (minor upgrades).
import { MIGRATIONS, SCHEMA_VERSION } from './db.js';
import { AppError } from '../service.js';

export const VERSION_KEY = 'schema-version';
export const LOCK_KEY = 'schema-migrating';
export const SETTING_UP_MESSAGE = 'Setting up Ride-Along on this site. This takes about a minute; try again shortly.';
const MISSING_TABLE = /Table '[^']*' doesn't exist|no such table/i;

/**
 * kv: KVS-like {get, set, delete}; driver: db.js driver; enqueueMigrate(): push one migrate event.
 * One instance per warm function instance (module level), so a current schema is checked in KVS only once.
 */
export function makeSchema({ kv, driver, enqueueMigrate, now = () => Date.now(), lockMs = 120000, retryMs = 60000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let ready = false;
  const schema = {
    version: SCHEMA_VERSION,
    async isCurrent() {
      if (ready) return true;
      if ((await kv.get(VERSION_KEY)) === SCHEMA_VERSION) ready = true;
      return ready;
    },
    /** Request path: never runs DDL. Throws AppError('setting_up') while the schema is behind. */
    async ensure() {
      if (await schema.isCurrent()) return;
      let lock = null;
      try { lock = await kv.get(LOCK_KEY); } catch { lock = null; }
      if (!lock || now() - Number(lock.at || 0) > lockMs) {
        try {
          await enqueueMigrate();
          await kv.set(LOCK_KEY, { at: now() });
        } catch (e) { console.error('could not queue the schema migration', e); }
      }
      throw new AppError('setting_up', SETTING_UP_MESSAGE);
    },
    /** Background path: run the migrations (retrying for up to retryMs, e.g. the DDL rate limit), then record the version. */
    async migrate() {
      if (await schema.isCurrent()) return { skipped: true, version: SCHEMA_VERSION };
      const start = now();
      for (let attempt = 0; ; attempt++) {
        try { await driver.migrate(MIGRATIONS); break; } catch (e) {
          if (now() - start >= retryMs) throw e; // the event is retried by Forge
          console.warn(`schema migration attempt ${attempt + 1} failed, retrying: ${e.message}`);
          await sleep(Math.min(5000 * 2 ** attempt, 20000));
        }
      }
      await kv.set(VERSION_KEY, SCHEMA_VERSION);
      try { await kv.delete(LOCK_KEY); } catch { /* the lock expires anyway */ }
      ready = true;
      return { migrated: true, version: SCHEMA_VERSION };
    },
    /** A query said a table or column is missing: the stored version is wrong, so check again next time. */
    async noteError(e) {
      if (!MISSING_TABLE.test(String(e?.message || ''))) return false;
      ready = false;
      try { await kv.delete(VERSION_KEY); } catch { /* best effort */ }
      return true;
    },
  };
  return schema;
}
