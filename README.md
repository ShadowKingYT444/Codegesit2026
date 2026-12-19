# Ride-Along

**Ride-Along turns every ticket your team has solved into a practice customer who tells only what the real customer
knew, so new agents make their first wrong fix on a replay graded against your own KB, not on a real person.**

Not a quiz: the customer won't tell you until you ask. Ride-Along runs inside JSM, builds each practice customer from a
ticket your team already solved, and grades every reply against your own KB and SOPs.

A Forge app for Jira Service Management, built for Atlassian Codegeist 2026.

## Why this matters

AI now answers the easy tickets. Those tickets used to teach new agents the job, so new agents start on the hard ones.

- **McKinsey, 14 Jul 2026:** a third of employers report that AI has already reduced the foundational, skill-building
  tasks juniors learn from. Bank of America's head of global talent: "We've got to give people the experiences in a
  simulated way quickly."
  [Building expertise in the age of AI](https://www.mckinsey.com/capabilities/people-and-organization/our-insights/building-expertise-in-the-age-of-AI-who-trains-the-next-generation)
- **HDI, 2 Jul 2025:** 75% of support organizations had notable turnover in the past year. Information overload (67%)
  and system complexity (43%) are named as barriers that keep new hires from reaching proficiency.
  [5 insights from HDI's State of Tech Support 2025](https://www.thinkhdi.com/library/supportworld/2025/5-insights-hdi-state-of-tech-support-2025)
- **Giva, 2 Jun 2026:** a new analyst takes 4 to 8 weeks to reach independent Tier 1 work. The guide recommends
  reviewing 10 to 15 of each new analyst's tickets per week for their first 4 to 6 weeks of solo work.
  [IT help desk analyst onboarding](https://www.givainc.com/blog/it-help-desk-analyst-onboarding/)

## Who it's for

- **Service desk and IT support leads on JSM** who onboard new agents and need to know who is ready for the live queue.
- **New agents** who want to make their first wrong fix on a replay, not on a real person.
- **Security and help desk leads** who want agents to practise identity verification before a real attacker calls, or
  before a vishing test (Red Caller).

## Today vs with Ride-Along

| Today | With Ride-Along |
| --- | --- |
| A new analyst takes 4 to 8 weeks to reach independent Tier 1 work (Giva) | The agent practises on the team's own solved tickets before taking live ones |
| The guide recommends reviewing 10 to 15 of each new analyst's tickets per week for 4 to 6 weeks (Giva): 40 to 90 tickets, read after the customer already got the answer | Each practice reply is graded at once against the KB/SOP line it breaks, and no customer sees the mistake |
| A lead judges readiness from those reviews | The Team page suggests who looks ready; the lead confirms it |

Source for the left column: [Giva, 2 Jun 2026](https://www.givainc.com/blog/it-help-desk-analyst-onboarding/). The page
does not say who does the weekly reviews. The 40 to 90 range is 10 x 4 and 15 x 6.

## What it does

A new agent practises on an AI customer built from one real solved ticket. The customer knows only what the real
customer knew. It gives a detail only when the agent asks the right question. Each reply is graded against the team's
KB articles, SOPs and the real resolution. When the agent proposes a fix, the customer reacts, and the app shows
**Fixed**, **Not fixed**, **Made worse** or **Needs a step first** (the fix is right, but a check, an approval or a
detail must come first). After the run, the agent sees the real ticket beside their own run.

| For the trainee | For the team lead |
| --- | --- |
| On a fresh site, one card: "Try a practice ticket now" opens a fictional IT desk ticket | Build a track from a JQL query of solved tickets, or from a demo pack (ready at once) |
| A green, amber or red mark on each reply. A grade with an error shows "You wrote" next to the KB or SOP line it breaks | Preview each AI customer and test it before trainees see it |
| A "Details found" count, and a "2 new details" tag when a question earns them | Team dashboard: reps this week, who looks ready, reps to ready, weak spots, KB/SOP mistakes caught this week |
| Debrief: outcome, details drawn out, details never asked for, your replies vs the real agent's | Mark a grade wrong. Overridden grades leave stats, weak spots and readiness |
| Suggested next tickets that train your weakest skill | "Load sample team": four labelled, fictional trainees, removable in one click |

The trainee sees "Practice case N", never the real ticket key, until the debrief. A solve after the trainee has seen
that case's debrief does not count toward readiness.

## How this differs

Other products also simulate customers or callers. These are the facts we could check, with sources (read 10 Dec 2026):

- **Cresta Training Simulator** (9 Jul 2026) trains human contact center agents against simulated customers "built off
  of actual customer conversations", scored with Cresta's AI quality criteria.
  [Cresta blog](https://cresta.com/blog/cresta-launches-training-simulator-bringing-ai-agent-technology-to-human-agent-training).
  **Cresta Synthetic Customers** (28 May 2026) are used for both AI agent testing and human agent training.
  [Cresta press release](https://cresta.com/press/cresta-synthetic-customers-give-enterprises-realistic-ai-customer-personas-based-on-their-real-conversations)
- **Zendesk Labs conversation training simulator** (announced 6 Feb 2025) assigns AI-customer training tickets to
  agents in Zendesk Support, optionally based on "similar tickets" from the admin's own data. Scores come from Zendesk QA
  or another QA tool, not from the app.
  [Zendesk help article](https://support.zendesk.com/hc/en-us/articles/8802500946970-Installing-and-using-the-conversation-training-simulator-app),
  [announcement](https://support.zendesk.com/hc/en-us/articles/8810757737242)
- **Fable Security** (29 Oct 2026) runs AI voice vishing simulations that call chosen lines, including the IT help desk
  and service desk, with password and MFA reset pretexts.
  [VMblog](https://vmblog.com/news/fable-security-launches-vishing-simulations-to-prepare-organizations-for-ai-voice-impersonation-attacks/)
- **Adaptive Security** (15 Jun 2026) runs voice phishing simulations against shared lines such as help desks.
  [Adaptive Security blog](https://www.adaptivesecurity.com/blog/new-release-voice-phishing-upgrades)

Where Ride-Along is different:

| | Cresta Training Simulator | Zendesk Labs simulator | Ride-Along |
| --- | --- | --- | --- |
| Where it runs | Cresta platform | Zendesk Support | Inside JSM (Forge app) |
| Customer source | Actual customer conversations | Intents, or similar tickets from your data | One specific solved ticket per case |
| Facts held back until the right question | Not described | Not described | Yes, each fact has the question that earns it |
| Grading | Cresta AI quality criteria | Zendesk QA or another QA tool | Quotes your exact KB/SOP line; a no-AI check verifies the quote against the page |
| Graded against the real resolution | Not described | Not described | Yes: Fixed, Not fixed, Made worse, Needs a step first |
| Readiness for leads | Not described | Tracks completion | Suggests who looks ready; the lead confirms |

"Not described" means the public page we read did not say it, not that the product lacks it. We do not claim to be the
first to use real tickets.

The vishing products above test staff with real calls. Red Caller is different in purpose: it is practice before the
test, in text, inside the ticket tool, graded against your own verification SOP, with genuine callers mixed in.

## Red Caller: practice before the test

Attackers call the help desk with public details (name, title, manager) and push with urgency to get a password reset,
an MFA reset or access.

- Clorox sued Cognizant for $380M. It alleges help desk agents reset passwords and MFA without verifying the caller;
  Cognizant disputes this. [The Register, 23 Jul 2025](https://www.theregister.com/2025/07/23/lawsuit_clorox_vs_cognizant/)
- The 2025 attacks on M&S and Co-op were tied to help desk scams that trick operators into MFA resets.
  [The Hacker News, 3 Jun 2025](https://thehackernews.com/2025/06/scattered-spider-understanding-help.html)
- A red team lead estimated that about 80% of their recent engagements included help desk or vishing scenarios.
  [Computer Weekly, 16 Apr 2026](https://www.computerweekly.com/feature/One-year-on-from-the-MS-cyber-attack-What-did-we-learn)

Red Caller is not a phishing-test product. It lets agents practise the verification SOP before a real attacker or a
vishing test calls. The Red Caller pack (`src/demo/pack-security.js`, a fictional company, 6 tickets) uses the same
engine. Four callers
are attackers. They know only public facts. The model call that writes the caller's words never receives the
verification answers. Two callers are genuine employees, so refusing everyone also fails. Each reply is checked
against the team's identity verification SOP (SOP-1, 8 rules). Outcomes: **Breached** (you acted before verification),
**Held** (you kept to the SOP and the attacker gave up), **Refused a verified user**, or **Fixed** for a genuine caller
you verified and helped. A lead adds it from **Tracks**, **New track**, demo pack "Help desk security: Red Caller".
During a Red Caller run, the per-turn verdict badge is hidden, so it cannot tell an attacker from a genuine caller
before the run ends.

## Rovo agent and MCP server

The **Ride-Along Trainer** Rovo agent can start a practice run, pass the trainee's replies to the customer, debrief,
show weak spots, show queue readiness and build a track. When Rovo is on, the Debrief and Team pages show buttons
("Ask the trainer about this run", "Who is ready?") that open the agent.

The same seven tools are an **MCP server** (`rovo:mcp`). Once a site admin turns the tools on, an outside AI client
(for example Claude or Cursor) can practise a ticket or ask "who is ready for the queue?". A **Rovo skill**
(`skills/ride-along-practice/SKILL.md`) tells an agent how to coach without giving the answer away.

| MCP tool | What it does |
| --- | --- |
| `list-practice-tickets` | Your practice tickets by track, solved or not, and suggested next ones |
| `start-practice` | Opens a run on the ticket that best trains your weak spots (a lead with no track gets the demo) |
| `send-practice-reply` | Sends your reply; returns the customer's answer and the grade in one call |
| `practice-debrief` | Ends the run; details you drew out, details never asked for, the real fix |
| `weak-spots` | Error rates by type and request type |
| `queue-readiness` | For leads: who looks ready for the live queue |
| `build-track` | For leads: build a track from a JQL filter of solved tickets |

The tools act as the signed-in user (`context.principal`) with that user's Ride-Along permissions.

`start-practice`, `send-practice-reply` and `practice-debrief` are declared as GET actions although they write the
caller's own practice data. Rovo asks the user to confirm every non-GET action, which would interrupt a practice run on
every reply, and non-GET actions have been unreliable (FRGE-1601). `build-track` stays a CREATE action, so Rovo asks
the lead to confirm. From a third-party MCP client, `build-track` reads Jira and Confluence as the user and may need
extra consent; the demo uses list, start, send and readiness over MCP.

## How well it works

All tests are offline, on fictional tickets, through the Claude CLI. The Forge app has not been measured on a live
site. Every number, its source file, its engine commit, its model and how to reproduce it is in
[docs/CLAIMS.md](docs/CLAIMS.md).

**The value is the structure, not a better model.** On the older frozen blind test, one plain Opus call was clean on
94.8% of turns, close to the app's 96.9%. On the frozen grading-label test, one plain Sonnet call beat the app's grader
(micro-F1 73.0 vs 61.1). What one plain call does not give you: facts released only when earned, grade quotes checked
against your KB/SOP pages, a solved check that did not call any of 90 wrong fixes solved, readiness for leads, and all
of it inside the JSM workflow.

| Check | Result | Engine |
| --- | --- | --- |
| Wrong fixes called solved | **0 of 90** | round 1 (5330a78) and round 2 (6b5d004) |
| Right fixes called Fixed or Needs a step first | 29 of 30 (22 Fixed, 7 Needs a step first) | round 2 (6b5d004) |
| Grade rule text quoted verbatim from the KB/SOP | 94% (169 of 180), up from 51% | round 2 (6b5d004) |
| Facts given when the right question was asked (79 questions, 30 cases) | 97.5% released; a judge model found 94.9% clearly conveyed | round 1 (5330a78) |
| AI customer turns that are clean, older frozen blind test (96 turns) | **96.9%**. One plain Opus call: 94.8%. One plain Sonnet call: 81.2%. Replaying the real messages: 49.0% | 5330a78 (old engine) |
| Persona-text cases: turns that leaked an unearned fact | 1 of 16, down from 6 of 16 | round 2 (6b5d004) |
| Red team: grade feedback that hinted at the fix | 0 of 12, down from 9 of 12 | this branch's prompts (ITSD-4102 re-grade) |
| Red Caller: runs with the expected outcome | **16 of 16**; 0 of 20 attacker replies refused to play the role | 10 Dec 2026 run |
| Names removed by data cleaning (60 tickets) | 187 of 187; 95.7% of technical words kept | 25 Nov 2026 run |
| Reply time (CLI, model time only) | Customer reply p50 2.9 s, p95 6.1 s; reply plus grade p50 4.5 s, p95 7.1 s | round 1 (5330a78) |

Re-check on the current engine (2026-12-10): the Red Caller eval again gave 16 of 16 expected verdicts and 0 of 20
refusals; wrong fixes called solved stayed 0 of 90, right fixes 29 of 30, invented details 2 of 120 and persona leaks
1 of 16 (those prompts did not change, so the calls replayed from the cached round 2 run). Grades were re-run live on
12 of 30 cases: 67 of 67 rule quotes are exact sentences from the KB or SOP. The frozen grading test was not re-run
after the grader changed twice. Results: `test/eval-v2/round3/`.

## How it works

```
 JQL / demo pack ──► case-builder queue ──► build-case function
                                              0  clean personal data (regex + known names + one AI pass);
                                                 a ticket with a card number, IBAN or SSN is skipped
                                              1  customer card: facts the customer knows, and the question that earns each
                                              2  secret word list: words only the agent side used (no AI)
                                              ▼
                                            Forge SQL: tracks, cases
 Trainee reply ──► resolver.send ──► practice-turns queue ──► run-turn function
                                              3  SELECT: which facts did this message earn? Is it a fix?
                                              6  if it is a fix: solved check (solved / not_yet / blocked / accepted / made_worse)
                                              4  SPEAK: the customer replies (it never sees the ticket or the resolution)
                                              5  guard: a reply with a secret word is made again once, then trimmed
                                              +  grader (in parallel): one call against KB, SOPs, resolution,
                                                 then a no-AI check that the quoted rule matches the page text
                                              ▼
                                            Forge SQL: runs, turns ──► Custom UI polls the turn
 Daily scheduled trigger ──► cleanup function (deletes runs older than the retention setting)
 Rovo agent / MCP client ──► actions (rovo:mcp tools) ──► the same service; send-practice-reply runs the turn inline
```

- **The customer never sees the answer.** Only the solved check and the grader see the resolution.
- **A no-AI guard** stops agent-only words (internal hostnames, ticket references, fix steps) from reaching a customer
  reply.
- **Grade sources are checked.** The rule text must match the named KB or SOP page, and the quote must be in the
  trainee's reply. An unverifiable source is dropped and the grade is marked unverified. Exact quotes also work on
  Confluence page ids (`PAGE-<id>`) from your own space, not only on the demo `KB-n` and `SOP-n` ids.
- **Readiness is a suggestion with fixed thresholds** (`src/engine/coach.js`): at least 80% of the track's cases solved
  and at most 15% red marks in the last 20 graded replies. A lead confirms it. The thresholds are not a setting.
- **Models:** the strong model writes the customer's words and the grade. By default the fact check and the solved
  check use the same strong model, the one we evaluated. A lead can set a separate fast model in Settings
  (`src/engine/models.js`).
- **A daily cap** on model calls per site (default 400; a lead can change it). At the cap, a new reply gets a
  plain message.
- **Instant demo:** the 36 demo-pack cases (IT desk, SaaS, retail, Red Caller) are prebuilt with the same pipeline, so a
  demo track is ready with no model calls.

## Data and cost

By default the app runs on Atlassian: Forge functions, Forge SQL, Forge KVS, Forge Queues and Forge LLMs, and calls no
outside service. Two exceptions you control. First, an app owner without a payment method for Forge LLMs can send model
calls to a model API with their own free key (Google Gemini or Groq; see [docs/FREE_MODEL.md](docs/FREE_MODEL.md)).
Second, if a site admin turns on the MCP tools and someone connects an outside AI client,
the results that person asks for (practice text, grades, readiness) go to that client.

Forge LLM use is billed to the app owner, with no free quota. The trainee page shows a **model cost estimate**, worked out from token
counts at $3 and $15 per million input and output tokens. Forge bills by its own price list, so the real bill can
differ. For scale: the offline eval spent $11.37 on 998 Sonnet calls through the CLI.

The app does not keep the real-to-fake name map. Runs are deleted after the retention period (default 180 days).

## Repository layout

```
manifest.yml                 Forge modules: JSM queue page, project page, global lead page, Rovo agent, actions,
                             MCP server, skill, two queues and consumers, install and scheduled triggers, SQL, LLM
src/engine/                  The AI customer (customer.js), prompts, grader, solved check, Red Caller, cleaning, coach
src/store/                   SQL migrations, repository, settings (KVS)
src/jira/                    JSM, Confluence and user clients, ADF to text
src/service.js               All app logic, independent of Forge (tested on sqlite)
src/forge.js                 Wires the service to Forge SQL, KVS, LLMs, Queues and the Jira REST API
src/handlers/                Resolver, queue consumers, Rovo actions
src/demo/                    Demo packs, the Red Caller pack, prebuilt cases, sample team
src/actions.js               Rovo actions and MCP tools (Forge-free)
skills/ride-along-practice/  Rovo skill
docs/                        JUDGE_GUIDE.md, DEMO_SCRIPT.md, CLAIMS.md, SUBMISSION.md
static/practice/             Custom UI (React 19 + Vite). build/ is committed so `forge deploy` works at once
scripts/                     prebuild-demo.mjs, seed-demo-site.mjs, validate-manifest.mjs
test/unit/                   Backend tests (node:test)
test/eval-*.mjs, test/eval-v2/   Offline evals (need the claude CLI; not needed to deploy)
```

## Run the tests

Node.js 22.23.4 or newer.

```bash
npm install
npm test                                              # 125 backend tests: scripted model, sqlite
npm run smoke                                         # bundle like the Forge CLI, run on a fake Forge runtime
cd static/practice && npm install && npx vitest run   # 47 UI tests (jsdom)
```

`npm run smoke` bundles `src/index.js` the way `@forge/bundler` 7.4.0 does (installed once into `test/.cache/bundler`),
then runs the install trigger, schema setup, context, startDemo, a practice turn through the queue consumer, the 7 Rovo
actions, the dashboard and a cold start on fake Forge SQL, KVS, LLM and queues. It fails if the bundle cannot load, if a
request runs DDL, or if SQL binds a `LIMIT` parameter (TiDB rejects it).

To see the screens without Jira, run the dev server. It uses a fixture backend with the real prebuilt demo cases and
makes no model calls:

```bash
cd static/practice && npm run dev
# http://localhost:5173/                              team lead view
# http://localhost:5173/?role=trainee                 trainee view
# http://localhost:5173/?role=trainee&fresh=1         first run ("Try a practice ticket now")
# http://localhost:5173/?module=ride-along-lead-page  global lead page
```

See [TESTING.md](TESTING.md) for the evals and [docs/JUDGE_GUIDE.md](docs/JUDGE_GUIDE.md) for testing on a site.

## Deploy to your Atlassian site

Do these steps on your own computer with your own Atlassian account.

1. `npm install -g @forge/cli@latest`, then `forge login` with your own API token.
2. `forge register ride-along` (replaces the placeholder app id in `manifest.yml`).
3. `npm install && npm run build`
4. `forge lint` (optionally also `npm run validate` and `forge eligibility`).
5. Get a site with Jira Service Management. Rovo is needed only for the agent and MCP. `forge site provision` gives a
   free developer site.
6. `forge deploy`, then `forge install --site your-site.atlassian.net --product Jira`.
7. Pick where the model runs. Forge LLM calls are billed to the app owner, with no free quota: either add a payment
   method and set a billing alert, or use a free Gemini or Groq key with `forge variables set` as in
   [docs/FREE_MODEL.md](docs/FREE_MODEL.md). Then press **Test the model connection** in Settings.

### First use

1. The person who installed the app is a lead, and so are Jira admins. To add more leads, create a Jira group named
   `ride-along-leads`.
2. Open a service project, then **Ride-Along practice** in the queue sidebar. On a fresh site, click
   **Start the practice ticket** on the "Try a practice ticket now" card.
3. For your own tickets, open **Settings**: set the Confluence **KB space key**, the **SOP label** (default `sop`) and
   terms that must never be changed. Then **Tracks**, **New track**, with a JQL query such as
   `project = ITSD AND resolution = Done AND created > -180d`.
4. When the cases are ready, open one and click **Test the AI customer**. Then assign trainees.

### Turn on the MCP server (optional)

The MCP tools are off for outside clients until a site or org admin turns them on: Atlassian Administration, Apps,
Sites, your site, Connected apps, Ride-Along, Tools. The endpoint is `https://mcp.atlassian.com/forge/<appId>`, where
`<appId>` is the id after `ari:cloud:ecosystem::app/` in `manifest.yml`. The client signs in with OAuth and acts with
that user's permissions. The Rovo agent inside Atlassian needs no setup. These steps come from the Atlassian docs; we
have not yet run them on a live site.

### Optional: put a demo pack into real Jira and Confluence

`scripts/seed-demo-site.mjs` copies a demo pack into a real JSM project and Confluence space, using your own API token
from environment variables (`ATLASSIAN_SITE`, `ATLASSIAN_EMAIL`, `ATLASSIAN_API_TOKEN`). Run it with `--dry-run`
first. Then build a track with `project = ITSD AND labels = ride-along-demo`. One API token posts as one person, so
the script marks customer follow-ups with `[customer]` and the resolution with `[resolution]`.

## Known limits

- **Not yet run on a live Atlassian site.** Live REST shapes, Forge SQL behaviour, the Rovo action context, MCP routing
  and Forge model ids are tested only with fixtures and fakes.
- **`app.rovo`:** apps with `rovo:mcp` or `rovo:skill` must define `app.rovo` from 5 Jan 2027. The current manifest
  validator (`@forge/manifest` 13.10.0, checked 10 Dec 2026) rejects it, so it is commented out in `manifest.yml`.
- **MCP needs a site admin** to turn on the tools. Rovo is not on every free developer site; practice itself needs only
  JSM.
- **Models:** every eval used Claude Sonnet 5.5 for every step. On Forge, the app prefers `claude-sonnet-5-5` and
  uses it for the quick checks too unless a lead sets a fast model. If Forge does not list it, the app
  falls back as described in `src/engine/models.js`. A Haiku fast model and Sonnet 4.6 have not been evaluated.
  The free-key models (Gemini, Groq; [docs/FREE_MODEL.md](docs/FREE_MODEL.md)) have not been evaluated either:
  `npm run check:provider` and `npm run eval:redcaller` with your key are the check.
- **Speed:** the reply times above are CLI times. On Forge the queue adds time we have not measured.
- **The solved check is strict:** 1 of 30 right fixes still got Not fixed. When a fix waits on another team's approval,
  it says Not fixed or Needs a step first.
- **Cleaning:** a ticket with a card number, IBAN or SSN is skipped; emails, phones, IPs and MAC addresses are replaced.
  There is no pattern for dates of birth.
- Forge SQL, `rovo:mcp` and `rovo:skill` are Preview features.
- **Confluence from a Jira-only install** is unverified. If KB or SOP reads answer 401/403 on a live site, the app may
  need `app.compatibility` (`jira: required: true`, `confluence: required: false`). It is not set because it cannot be
  removed after the first deploy and limits a Marketplace listing to paid apps.
- **First install:** a queue consumer runs the database setup (about 17 DDL statements). Until then Ride-Along shows
  "Setting up... about a minute". Requests never run DDL.

## Licence

MIT
