# Ride-Along: testing

How to run the automated tests, look at the screens without Jira, run the offline evals, and check the app on a site.
Judges: start with [docs/JUDGE_GUIDE.md](docs/JUDGE_GUIDE.md). Every quoted number and its source is in
[docs/CLAIMS.md](docs/CLAIMS.md).

## 1. Automated tests

Node.js 22.23.4 or newer. From the repository root:

```sh
npm ci
npm --prefix static/practice ci
npm test                                   # backend
(cd static/practice && npx vitest run)     # UI
npm --prefix static/practice run build
```

Expect **125 backend tests** and **47 UI tests** to pass (counted 2026-12-19; re-run before quoting a number).
The backend suite runs the whole service on `node:sqlite` with an in-memory KVS and a scripted model. It covers the
engine, the first-run demo (`startDemo`), the sample team, overrides, grade source checks, the daily model cap, model
selection, PII patterns, retention cleanup, the Red Caller outcomes and the Rovo/MCP actions. The UI suite uses fixture
data in jsdom. No test calls a real model or Atlassian.
`npm run smoke` bundles the backend like the Forge CLI and runs it on a fake Forge runtime (install trigger, schema setup, a practice turn, the Rovo actions, Settings and the model connection test, a cold start with no DDL). It runs three times: with Forge LLMs, and with `LLM_PROVIDER=groq` and `gemini` against a fake model API, to check the free-key path in the real bundle.

To check a real free model API on the demo ticket before you deploy: `LLM_PROVIDER=gemini LLM_API_KEY=<key> npm run check:provider` (see [docs/FREE_MODEL.md](docs/FREE_MODEL.md)).

With the Forge CLI installed, `npm run validate` checks the manifest offline with the CLI's own validator, and
`forge lint` checks the code.

## 2. Smoke test in the browser (no Jira, no model calls)

```sh
npm --prefix static/practice run dev -- --host 127.0.0.1 --port 5173
```

The dev server uses a fixture backend (`static/practice/src/mock.js`) with the real prebuilt demo cases. It releases a
customer detail by keyword, not with a model. Useful URLs:

| URL | Shows |
| --- | --- |
| `/?role=trainee&fresh=1` | First run: the "Try a practice ticket now" card |
| `/?role=trainee` | Trainee home with an assigned track |
| `/` | Lead view (Tracks, Team, Settings) |
| `/?module=ride-along-lead-page` | Global lead page |
| `/?setup=1` | The "Setting up Ride-Along…" message on first load |
| `/?cap=1` | The daily model limit message on send |
| `/?demo=off&role=trainee&fresh=1` | A trainee on a site where the demo is turned off |

Smoke steps:

1. `/?role=trainee&fresh=1`: click **Start the practice ticket**.
2. Send "Can you try again?" (no new detail), then "Which network are you on, and what GlobalProtect version do you
   have?" (a "2 new details" tag; Details found goes up).
3. Send "Please reinstall GlobalProtect." Expect a red grade with "You wrote" and "KB-1 says", and the KB-1 rule word
   for word. Click the KB-1 chip.
4. Send "Switch to the Brightwater-TCP gateway and connect." Expect **Fixed**. Open the debrief: tiles, the missed
   detail with "Never asked...", and the real ticket beside your run.
5. In the lead view: **Team**, **Load sample team**, **Confirm ready**, open a debrief and mark a grade wrong
   ("Overridden by lead"), then **Remove sample team**.
6. `/?role=trainee`: the home page lists a Red Caller track and two finished runs, one Breached and one Held. These
   are fixture tickets, not the real Red Caller pack; a live Red Caller run needs a site.

## 3. Offline evals (need the Claude CLI; cost money)

These call `claude -p --model sonnet` (claude-sonnet-5-5 on 2026-12-10). They are not part of `npm test` and are not
needed to deploy.

| Eval | Command | Results |
| --- | --- | --- |
| Engine eval, 30 demo cases (leak, recall, solved check, grader, latency) | `cd test/eval-v2 && LLM_PARALLEL=4 node eval.mjs && node score.mjs` (about $11, 13 min) | `test/eval-v2/summary.json` |
| Round 2 re-eval of the fix turns and persona cases | `node round2/subset.mjs && node round2/score.mjs` (after the above; about $7) | `test/eval-v2/round2/summary.json` |
| Red Caller drill, 16 scripted runs | `OUT=test/results/eval-redcaller.json node test/eval-redcaller.mjs` | `test/results/eval-redcaller.json` |
| Frozen blind test (older harness, outside this repo) | `SIM_DIR=<validation/sim> node test/run-sim.mjs t01 t02 t03 t04` | `test/eval-v2/frozen_regression.txt`, `frozen_baselines.txt` |
| Solved check on the blind-test worlds | `SIM_DIR=<validation/sim> npm run eval:solved -- dev01 dev02 t01 t02 t03 t04` | `test/results/eval-solved.json` |
| Data cleaning on the blind-test worlds | `SIM_DIR=<validation/sim> npm run eval:pii -- dev01 dev02 t01 t02 t03 t04` | `test/results/eval-pii.json` |

Eval results and the model-call cache go to `test/.cache/` (git-ignored). See `test/eval-v2/README.md` for details.

## 4. Check on a Jira site

Follow the deploy steps in the [README](README.md#deploy-to-your-atlassian-site). Use a fresh site and, if you can, a
second admin account that did not build the app.

1. Install. Open a service project, **Ride-Along practice** in the queue sidebar. The first load may show "Setting up
   Ride-Along…" for about a minute.
2. Click **Start the practice ticket**. Run the same replies as the smoke test. Note the real wait per turn.
3. **Team**, **Load sample team**; check the tiles; remove the sample team.
4. **Tracks**, **New track**, demo pack **Help desk security: Red Caller**. Run one case to Breached and one to Held.
   Check that no verdict badge shows on a turn until the run ends.
5. **Settings**: check the models in use and today's model calls against the daily limit.
6. With Rovo: ask **Ride-Along Trainer** to start practice, send two replies, and ask "Who is ready for the queue?".
7. MCP: have a site admin turn on the tools (README, "Turn on the MCP server"), connect an MCP client, and repeat step 6.
8. For your own tickets: set the KB space key and SOP label in Settings, build a track from a JQL query of solved
   tickets, and check that a grade cites the expected Confluence page (`PAGE-<id>`) with an exact quote.
   For the demo video, seed the site first with `scripts/seed-demo-site.mjs` and use
   `project = ITSD AND labels = ride-along-demo`.
9. Time 20 turns and write the median and slowest reply and grade times into docs/JUDGE_GUIDE.md.

What only a live site can show: real REST shapes, Forge SQL behaviour, the Rovo action context, MCP routing, the
Forge model ids in use, and queue and model timings. None of these has been checked yet.
