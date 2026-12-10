// Wire the Forge platform into the service: Forge SQL, KVS, LLMs, async events and product APIs.
// Named imports only: package.json has "type": "module", so the Forge bundler (webpack) treats src as strict ESM and
// a default import of a CommonJS @forge/* package gives the whole exports object, not exports.default
// (`sql.prepare` and `new Resolver()` then crash at load). `npm run smoke` bundles like Forge and checks this.
import { asApp, asUser, assumeTrustedRoute } from '@forge/api';
import { sql, migrationRunner } from '@forge/sql';
import { kvs } from '@forge/kvs';
import * as forgeLlmApi from '@forge/llm';
import { Queue } from '@forge/events';
import { forgeSqlDriver } from './store/db.js';
import { makeSchema } from './store/schema.js';
import { makeRepo } from './store/repo.js';
import { makeSettings } from './store/settings.js';
import { forgeLlm } from './engine/llm.js';
import { pickModels, modelLister } from './engine/models.js';
import { makeJsm } from './jira/jsm.js';
import { makeConfluence } from './jira/confluence.js';
import { makeService } from './service.js';
import { makeUsers } from './jira/users.js';

const caseQueue = new Queue({ key: 'case-builder' });
const turnQueue = new Queue({ key: 'practice-turns' });
const migrateQueue = new Queue({ key: 'schema-migrations' });
const driver = forgeSqlDriver(sql, migrationRunner);
// module level: a warm instance checks the stored schema version in KVS once
export const schema = makeSchema({ kv: kvs, driver, enqueueMigrate: () => migrateQueue.push({ body: { reason: 'lazy' } }) });
// list() is in @forge/llm 1.1.0; the lister caches the answer and never caches a failure for long
const listModels = modelLister(typeof forgeLlmApi.list === 'function' ? forgeLlmApi.list : null);

// Paths below are built by our own code from fixed templates plus encoded values, so they are trusted routes.
const API = { asApp, asUser };
const jiraAs = (who) => (path, opts) => API[who]().requestJira(assumeTrustedRoute(path), opts);
const confAs = (who) => (path, opts) => API[who]().requestConfluence(assumeTrustedRoute(path), opts);

/**
 * userContext: true inside a resolver or Rovo action (asUser works), false in consumers and scheduled jobs.
 * Requests never run DDL: while the schema is behind they get AppError('setting_up'). Background jobs migrate.
 */
export async function forgeService({ userContext = false } = {}) {
  if (userContext) await schema.ensure(); else await schema.migrate();
  const repo = makeRepo(driver);
  const settings = makeSettings(kvs);
  return makeService({
    repo,
    settings,
    llmFor: (model) => forgeLlm(forgeLlmApi.chat, { model }),
    resolveModels: async (s) => pickModels(s, await listModels()),
    jsmApp: makeJsm(jiraAs('asApp')),
    jsmUser: userContext ? makeJsm(jiraAs('asUser')) : makeJsm(jiraAs('asApp')),
    // background work (case building, grading context, SOPs) reads Confluence as the app; trainee KB reads go as the
    // user, so a trainee only ever sees pages they could open themselves
    confluence: makeConfluence(confAs('asApp')),
    confluenceUser: makeConfluence(confAs(userContext ? 'asUser' : 'asApp')),
    users: makeUsers(settings, { userContext, jiraApp: jiraAs('asApp'), jiraUser: userContext ? jiraAs('asUser') : null }),
    enqueue: {
      async buildCase(caseIds) {
        for (let i = 0; i < caseIds.length; i += 50) {
          await caseQueue.push(caseIds.slice(i, i + 50).map((caseId) => ({ body: { caseId }, concurrency: { key: 'case-build', limit: 5 } })));
        }
      },
      async runTurn(turnId) { await turnQueue.push({ body: { turnId } }); },
    },
  });
}

/** avi:forge:installed:app: remember who installed the app (they are a lead). KVS only, so it cannot break the install. */
export async function recordInstaller(event) {
  const id = event?.installerAccountId || event?.context?.installerAccountId;
  if (id) await makeSettings(kvs).setInstaller(id);
  return { ok: true };
}

/** Mark a turn failed without the service (used when the consumer fails before processTurn could run). */
export async function failTurnById(turnId, error) {
  if (!turnId) return;
  await makeRepo(driver).failTurn(turnId, String(error?.message || error || 'failed'));
}

/** Lifecycle triggers queue the migration: the consumer may run 15 minutes, a trigger only 25-55 seconds. */
export async function queueMigration(reason) {
  await migrateQueue.push({ body: { reason } });
}
