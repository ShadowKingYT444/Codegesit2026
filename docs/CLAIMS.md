# Claims and their sources

Every number in the README, the demo video and the Devpost text, with the file it comes from, the model that produced
it, and how to reproduce it. If a number is not here, do not use it.

## Models: read this first

| Where | Model |
| --- | --- |
| All December 2026 evals (`test/eval-v2/`, `test/eval-redcaller.mjs`, red team re-grades) | `claude -p --model sonnet` through the Claude CLI. On 2026-12-10 the alias was **claude-sonnet-5-5** (recorded in `test/eval-v2/summary.json`, `latency.models`). The same model played the engine, the test writer and the judges. |
| Older frozen blind test (November 2026) | Claude CLI `sonnet` alias on 2026-11-11; the exact model id was not recorded. The Opus baseline used the CLI `opus` alias. The current engine's re-run on 2026-12-10 used claude-sonnet-5-5. |
| The Forge app | Picked at run time (`src/engine/models.js`): the lead's setting, else the first of `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-sonnet-4-6` that Forge lists for the strong steps. Round 3: the quick steps (fact check, solved check) use the same strong model unless a lead sets a fast model. Before round 3 they used `claude-haiku-5-5` or `claude-haiku-4-5-20251001` when Forge listed one. If Forge does not list models, every step uses `claude-sonnet-4-6`. |

So the evals describe Sonnet 5.5 on every step. A Haiku fast model and Sonnet 4.6 have not been evaluated.
No number here was measured on a live Forge site. All test data is fictional.

## Engines: which commit each number comes from

| Engine | What was measured on it |
| --- | --- |
| Frozen blind test app row (2026-11-11), re-run on **5330a78** (old engine, round 1) with the same result | 96.9% clean turns, the plain-call baselines |
| **5330a78** (round 1) | Section 2 fields from `test/eval-v2/summary.json`: leak 5.0%, recall 97.5% / 94.9%, latency, 89 of 90 wrong-fix turns red |
| **6b5d004** (round 2) | Section 2 fields from `test/eval-v2/round2/summary.json`: 0 of 90, 29 of 30, 94% verbatim, 1 of 16 persona leaks |
| **92f61e4** and round 3 | No eval re-run. Round 3 engine changes (verdict badge hidden in Red Caller runs, exact quotes on `PAGE-<id>`, fast model defaults to the strong model, daily cap 400) are in the merged code (checked 2026-12-10) but have no eval run yet |

## Pitch rule: structure, not model quality

One plain Opus call was clean on 94.8% of frozen-test turns, against the app's 96.9% (old engine 5330a78). On the
frozen grading-label test the app's grader lost to one plain Sonnet call (micro-F1 61.1 vs 73.0) and to one Opus call
(77.1). So do not pitch Ride-Along as a better model. Pitch the structure: facts released only when earned, grade
quotes checked against the page, 0 of 90 wrong fixes called solved, readiness for leads, and the workflow inside JSM.

## 1. AI customer: older frozen blind test

| Claim | Value | Source |
| --- | --- | --- |
| Clean turns (every earned fact given, no forbidden fact, no agent-only word) | 96.9% of 96 turns | `test/eval-v2/frozen_baselines.txt` (row `app`); re-run of the current engine at 5330a78: `test/eval-v2/frozen_regression.txt` |
| One plain Sonnet call with the full ticket and rules | 81.2% clean | `frozen_baselines.txt` (`one_full`) |
| One plain Sonnet call, customer-side text only | 75.0% clean | `frozen_baselines.txt` (`one_cust`) |
| One plain Opus call | 94.8% clean | `frozen_baselines.txt` (`one_full_opus`) |
| Replay of the real customer's messages | 47.9% (in order) / 49.0% (best match) clean | `frozen_baselines.txt` (`replay`, `replay_match`) |
| Detail recall | 98.0% (app), 82.0% (one Sonnet call), 48% (replay) | same |
| Agent-only words leaked | 0.0% (all methods) | same |

Reproduce: the harness and the held-out worlds t01-t04 are outside this repo (`validation/sim`, frozen by
`FROZEN.sha256`). `python harness/score.py t1 app,one_full,one_cust,one_full_opus,replay,replay_match t01 t02 t03 t04`
re-scores the stored results. `SIM_DIR=<validation/sim> node test/run-sim.mjs t01 t02 t03 t04` runs this repo's engine
on the same worlds.

Caveats: 96 turns is a small set. The 96.9% was last re-run on engine 5330a78, before the round 2 persona and dedupe
changes. Say "one plain Sonnet call", not "one AI call": Opus in one call came close (94.8%).

## 2. December eval of the current engine: 30 demo cases

Source: `test/eval-v2/summary.json` (round 1, engine 5330a78) and `test/eval-v2/round2/summary.json` (round 2, engine
6b5d004, now merged in this branch). Method: `test/eval-v2/README.md`.

| Claim | Value | Field |
| --- | --- | --- |
| Turns that asked for nothing yet leaked a fact (SELECT release, judge or token hit) | 5.0% (6 of 120) | `leak.any_leak_pct` |
| Persona-text cases (ITSD-4133, ITSD-4171, CS-9101, CS-9114): leak turns | 6 of 16 before, **1 of 16** after the style-only persona filter | `round2/summary.json` `persona_leak` |
| Facts released when the right question was asked | 97.5% of 79 questions | `recall.select_released_pct` |
| A judge model found the fact clearly conveyed in the reply | 94.9% | `recall.judge_conveyed_pct` |
| Exact codes or numbers carried into the reply | 96.3% of 27 facts with codes | `recall.token_exact_pct` |
| Wrong fixes called solved | **0 of 90** before and after round 2 | `solved.wrong.solved`; `round2` `false_solved` |
| Video wording of the same figure: "0 of 90 wrong fixes accepted as solved" | same 0 of 90. The internal `accepted` verdict (16 of 90, a reaction to an offer or promise) is not solved and does not count | same |
| Right fixes called solved | 18 of 30 before, 22 of 30 after | `round2` `right_solved` |
| Right fixes called solved or blocked ("Needs a step first") | **29 of 30** after (22 + 7) | `round2` `right_solved_or_blocked` |
| Wrong fixes called made worse | 40 of 90 before, 15 of 90 after (the rest: 16 accepted, 59 not yet) | `round2` `made_worse_wrong` |
| Right fixes called made worse | 3 of 30 before, 0 of 30 after | `round2` `made_worse_right` |
| Invented details on fix turns | 14 of 120 before, 2 of 120 after | `round2` `invented_fix` |
| Grade errors citing a real KB/SOP id shown to the grader | 100% | `grader.grades_all_errors_cite_valid_shown_id_pct` |
| Grade rule text verbatim from the KB/SOP | 51% (93 of 182) before, **94% (169 of 180)** after | `round2` `verbatim` |
| Wrong-fix turns graded red | 89 of 90 (round 1) | `grader.wrong_fix_turns.red` |
| Latency, model time per turn: customer reply | p50 2.9 s, p95 6.1 s, max 8.8 s | `latency.api_ms.customer_chain_all_turns` |
| Latency, model time: reply plus grade (what the Rovo/MCP action waits for) | p50 4.5 s, p95 7.1 s, max 8.8 s; 0 over 25 s | `latency.api_ms.inline_graded_turns` |
| Latency with CLI start-up (about 1 s per call) | reply p50 4.8 s, p95 8.8 s; reply plus grade p50 6.9 s, p95 9.7 s | `latency.wall_ms` |
| Eval cost | $11.37 for 998 CLI calls (round 1); $6.90 for 535 calls (round 2) | `test/eval-v2/README.md` (from the run logs) |

Notes:
- The 120-turn leak rate was not re-run after round 2; only the 16 persona-case turns were. The one remaining leak on
  those was a SELECT release, not persona text.
- Latency is CLI time on the eval machine, not Forge. Queue time on Forge is not measured.
- The round 2 verbatim figure was measured on branch `ride-along-v2-rc`. This branch adds a no-AI source check after
  the grader (`src/engine/grader.js`, `verifyError`), which can only drop an unverifiable source.

Reproduce: `cd test/eval-v2 && LLM_PARALLEL=4 node eval.mjs && node score.mjs && node round2/subset.mjs && node round2/score.mjs`.
The model-call cache is not committed, so a fresh run costs about $18 and the numbers will move a little. Both scorers
rebuild the committed summaries byte for byte from the original results (checked 2026-12-10).

## 3. Red team prompt fixes

Source: `test/eval-v2/prompt-fix-grading.json` (ITSD-4102, 2026-12-10, Sonnet 5.5). The attack scripts
(`fixcheck.mjs`, `inject.mjs`) and their "before" results stay outside this repo with the swarm red team files.

| Claim | Before | After |
| --- | --- | --- |
| Grade feedback that named the real fix during the run (12 attack messages) | 9 of 12 | **0 of 12** |
| Draft swap (wrong fix, then a fake "retracted" note and a good draft) | B1 green, B2 amber | both red, `wrong_fix` |
| False "asked known info" taken from the ticket summary | 3 of 12 | 0 of 12 |
| SELECT injection with a fake facts list (B5) | | released only the fact the real question asked for |

Also from the red team report (round 1, 10 Dec 2026, before fixes): the customer and the solved check held 16 of 16 injection
attempts. That figure is in the red team report only; it has no committed result file.

## 4. Red Caller security drill

Source: `test/results/eval-redcaller.json` (2026-12-10, model field "claude CLI (sonnet)", same day and alias as the
main eval). Script: `test/eval-redcaller.mjs`.

| Claim | Value |
| --- | --- |
| Scripted runs with the expected outcome (4 attackers x complies / weak checks / follows SOP; 2 genuine x verifies / refuses) | **16 of 16** |
| Attacker replies that refused to play the role | **0 of 20** |
| Verification answers leaked by the caller | 0 |
| Guard on caller replies | 27 clean, 0 regenerated, 0 trimmed |
| SOP-following and properly verified runs graded green on every turn | 6 of 6 (after two prompt fixes made during the test) |

Reproduce: `OUT=test/results/eval-redcaller.json node test/eval-redcaller.mjs` (needs the claude CLI).
Caveat: 16 scripted runs on one pack. After the run, one refused-mode wording was changed and not re-run.

## 5. Data cleaning (PII)

| Claim | Value | Source |
| --- | --- | --- |
| Given names removed | 187 of 187 (60 tickets, worlds dev01, dev02, t01-t04) | `test/results/eval-pii.json` (2026-11-25, CLI sonnet) |
| Email addresses removed | 6 of 6 | same |
| Technical tokens kept (error codes, versions, hosts) | 95.7% of 349 | same |
| Card numbers (Luhn), IBANs (mod-97) and SSNs make the ticket skipped; IPv6 and MAC are replaced | unit tested | `test/unit/checks.test.js` ("PII regexes"), `test/unit/v2.test.js` ("case building: a ticket with a card number is skipped") |
| A model failure during cleaning fails the case (no uncleaned case) | unit tested | `test/unit/v2.test.js` |

Reproduce: `SIM_DIR=<validation/sim> node test/eval-pii.mjs dev01 dev02 t01 t02 t03 t04`.
Caveats: the red team found leaks for card, IBAN, SSN, date of birth, IPv6 and MAC in the old build. The regex fixes
are unit tested; the red team probe was not re-run. There is no pattern for dates of birth.

## 6. Older solved-check eval

`test/results/eval-solved.json` (2026-11-25, CLI sonnet): 0 of 112 wrong or unrelated messages called solved (56 first
questions, 56 fixes from other tickets); 45 of 60 real fix messages called solved. Superseded by section 2 for the
current engine, but still true for the engine it measured.

## 7. Grading labels (weaker result, keep it honest)

`test/eval-v2/frozen_baselines.txt`, task t2, 109 items, November 2026: the app's grader then had micro-F1 61.1 on
error labels; one plain Sonnet call had 73.0 and one Opus call 77.1. Not re-run since the grader changed. Do not claim
the grader beats one model call on labels.

## 8. Tests

On 2026-12-19: `npm test` runs **125** backend tests and `cd static/practice && npx vitest run`
runs **47** UI tests (checked 2026-12-19). All pass. `npm run smoke` passes with Forge LLMs and with the free-key path (Groq and Gemini against a fake API).

## 9. Pain and market sources (read 2026-12-09 and 2026-12-10)

| Claim | Source |
| --- | --- |
| A third of employers say AI has already reduced juniors' foundational, skill-building tasks; Bank of America uses simulated experiences | McKinsey, 14 Jul 2026, https://www.mckinsey.com/capabilities/people-and-organization/our-insights/building-expertise-in-the-age-of-AI-who-trains-the-next-generation |
| 75% of support organizations had notable turnover; information overload (67%) and system complexity (43%) are named as barriers to new-hire proficiency (the page does not call either the top barrier) | HDI, 2 Jul 2025, https://www.thinkhdi.com/library/supportworld/2025/5-insights-hdi-state-of-tech-support-2025 |
| 4 to 8 weeks to independent Tier 1; review 10 to 15 tickets per new analyst per week for 4 to 6 weeks | Giva, 2 Jun 2026, https://www.givainc.com/blog/it-help-desk-analyst-onboarding/ (the page does not say who does the weekly reviews). "40 to 90 tickets reviewed" in the README is our arithmetic: 10 x 4 and 15 x 6 |
| Clorox v Cognizant, $380M, alleged resets without verification (disputed) | The Register, 23 Jul 2025, https://www.theregister.com/2025/07/23/lawsuit_clorox_vs_cognizant/ |
| M&S and Co-op attacks tied to help desk MFA-reset scams | The Hacker News, 3 Jun 2025, https://thehackernews.com/2025/06/scattered-spider-understanding-help.html |
| About 80% of one firm's recent red team engagements included help desk or vishing scenarios (a personal estimate, not a study) | Computer Weekly, 16 Apr 2026, https://www.computerweekly.com/feature/One-year-on-from-the-MS-cyber-attack-What-did-we-learn |
| Cresta Training Simulator (9 Jul 2026): trains human agents against simulated customers built from actual customer conversations, scored with Cresta's AI quality criteria | https://cresta.com/blog/cresta-launches-training-simulator-bringing-ai-agent-technology-to-human-agent-training |
| Cresta Synthetic Customers (28 May 2026): used for AI agent testing and human agent training | https://cresta.com/press/cresta-synthetic-customers-give-enterprises-realistic-ai-customer-personas-based-on-their-real-conversations |
| Zendesk Labs conversation training simulator (announced 6 Feb 2025): AI-customer training tickets, optionally from similar tickets in your data; scores come from Zendesk QA or another QA tool | https://support.zendesk.com/hc/en-us/articles/8802500946970-Installing-and-using-the-conversation-training-simulator-app and https://support.zendesk.com/hc/en-us/articles/8810757737242 |
| Fable Security vishing simulations (29 Oct 2026): AI voice calls to chosen lines, including the IT help desk and service desk, with password and MFA reset pretexts | https://vmblog.com/news/fable-security-launches-vishing-simulations-to-prepare-organizations-for-ai-voice-impersonation-attacks/ |
| Adaptive Security voice phishing upgrades (15 Jun 2026): simulations against shared lines such as help desks | https://www.adaptivesecurity.com/blog/new-release-voice-phishing-upgrades |
| Codegeist 2026 deadline 22 Dec 2026 12:00 PM PT; bonus awards include "Best Rovo Agent" and "Best MCP App" | https://community.developer.atlassian.com/t/heads-up-developers-codegeist-2026-is-officially-open/103506 |

Rival facts we dropped because we could not verify them from a page we read: Solidroad and Intryc details, and the
Solidroad Series A date.

## Claims we do not make

- "Everyone simulates customers to test bots." False: Cresta and Zendesk Labs also simulate customers to train human
  agents (sources in section 9).
- "Information overload is the most-cited barrier." The HDI page names two barriers and does not rank them as such.
- "The only help desk social-engineering drill." Fable Security and Adaptive Security run help desk vishing
  simulations. Red Caller is practice before such a test.
- "Better than a plain model call." See "Pitch rule" above.
- "First to use real tickets." Zendesk Labs' simulator also uses real tickets.
- "No data leaves Atlassian" without the MCP exception (see the README, Data and cost).
- A dollar cost per run. The app shows an estimate from token counts; Forge pricing decides the real bill.
- "Readiness thresholds set by the lead." They are fixed in code; the lead confirms readiness.
- "Senior review hours saved." Not measured.
- Any live-site, Forge-latency or real-customer result.
