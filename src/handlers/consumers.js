// Async event consumers: case building (one event per ticket), practice turns (model calls up to 5 minutes) and the
// schema migration. Lifecycle triggers and the retention job live here too.
// makeResolver is a named export of @forge/resolver: no default-import interop (see forge.js).
import { makeResolver } from '@forge/resolver';
import { forgeService, recordInstaller, queueMigration, failTurnById, schema } from '../forge.js';

export const buildCase = makeResolver({
  build: async ({ payload }) => {
    const s = await forgeService();
    return s.buildCase(payload.caseId);
  },
});

export const runTurn = makeResolver({
  // processTurn fails the turn on any error inside it; this catch covers what happens before (schema, service setup),
  // so a turn is never left pending. The service also treats a pending turn older than 3 minutes as failed.
  turn: async ({ payload }) => {
    try {
      const s = await forgeService();
      return await s.processTurn(payload.turnId);
    } catch (e) {
      console.error('practice turn failed before it could run', e);
      try { await failTurnById(payload?.turnId, e); } catch (e2) { console.error('could not mark the turn failed', e2); }
      return { failed: true, error: String(e?.message || e) };
    }
  },
});

// schema-migrations queue: runs the idempotent migrations (retries the DDL rate limit for a minute, then throws so
// Forge retries the event) and stores the schema version in KVS.
export const migrate = makeResolver({
  migrate: async ({ payload }) => {
    const r = await schema.migrate();
    console.log(`schema ${r.skipped ? 'already current' : 'migrated'} (${r.version}, ${payload?.reason || 'event'})`);
    return r;
  },
});

export async function cleanup() {
  const s = await forgeService();
  const r = await s.cleanup();
  console.log(`retention: deleted ${r.deleted} old practice runs`);
  return r;
}

// App lifecycle trigger (avi:forge:installed:app, avi:forge:upgraded:app): records the installer as a lead and queues
// the schema migration. Never throws: if the push fails, the first request queues it (lazy fallback).
export async function installed(event) {
  const out = { ok: true };
  try { await recordInstaller(event); } catch (e) { console.error('recording the installer failed', e); out.ok = false; }
  try { await queueMigration(event?.upgraderAccountId ? 'upgraded' : 'installed'); } catch (e) { console.error('queueing the migration failed', e); out.ok = false; }
  return out;
}
