// Wire the Forge platform into the service: Forge SQL, KVS, LLMs, async events and product APIs.
// Named imports only: package.json has "type": "module", so the Forge bundler (webpack) treats src as strict ESM and
// a default import of a CommonJS @forge/* package gives the whole exports object, not exports.default
// (`sql.prepare` and `new Resolver()` then crash at load). `npm run smoke` bundles like Forge and checks this.
import { asApp, asUser, assumeTrustedRoute, fetch as forgeFetch } from '@forge/api';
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
import { providerFromEnv, providerInfo, openAiLlm, ProviderError } from './engine/provider.js';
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
    ...modelDeps(),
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

/**
 * Where the model runs, from environment variables (engine/provider.js). Forge LLMs by default; an OpenAI-compatible API
 * with the owner's key (for example a free Gemini or Groq key) when LLM_PROVIDER is set. A bad setup does not break the
 * app: every model call then fails with the setup message, and Settings shows it.
 */
function modelDeps() {
  let p;
  try { p = providerFromEnv(process.env); } catch (e) { p = { kind: 'broken', error: e.message }; }
  if (p.kind === 'forge') {
    return {
      llmFor: (model) => forgeLlm(forgeLlmApi.chat, { model }),
      resolveModels: async (s) => pickModels(s, await listModels()),
      providerInfo: () => providerInfo(p),
    };
  }
  if (p.kind === 'broken') {
    const fail = async () => { throw new ProviderError(p.error); };
    return {
      llmFor: (model) => ({ usage: { calls: 0, input: 0, output: 0 }, model, text: fail, json: fail }),
      resolveModels: async () => ({ strong: 'not set up', fast: 'not set up' }),
      providerInfo: () => ({ provider: 'error', providerLabel: 'Model API not set up', error: p.error }),
    };
  }
  // the lead's model settings are Forge model ids, so they do not apply here; the variables choose the models
  return {
    llmFor: (model) => openAiLlm(forgeFetch, { baseUrl: p.baseUrl, apiKey: p.apiKey, model }),
    resolveModels: async () => ({ strong: p.strong, fast: p.fast }),
    providerInfo: () => providerInfo(p),
  };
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
