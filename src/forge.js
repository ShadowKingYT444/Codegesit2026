// Wire the Forge platform into the service: Forge SQL, KVS, LLMs, async events and product APIs.
import api, { assumeTrustedRoute } from '@forge/api';
import sql, { migrationRunner } from '@forge/sql';
import { kvs } from '@forge/kvs';
import * as forgeLlmApi from '@forge/llm';
import { Queue } from '@forge/events';
import { forgeSqlDriver } from './store/db.js';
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
const driver = forgeSqlDriver(sql, migrationRunner);
// list() is in @forge/llm 1.1.0; the lister caches the answer and never caches a failure for long
const listModels = modelLister(typeof forgeLlmApi.list === 'function' ? forgeLlmApi.list : null);

// Paths below are built by our own code from fixed templates plus encoded values, so they are trusted routes.
const jiraAs = (who) => (path, opts) => api[who]().requestJira(assumeTrustedRoute(path), opts);
const confAs = (who) => (path, opts) => api[who]().requestConfluence(assumeTrustedRoute(path), opts);

/** userContext: true inside a resolver or Rovo action (asUser works), false in consumers and scheduled jobs. */
export async function forgeService({ userContext = false } = {}) {
  const repo = makeRepo(driver);
  await repo.migrate();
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
