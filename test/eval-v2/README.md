# Engine evals, December 2026 (v2)

These scripts measure the AI customer, the solved check and the grader on the 30 prebuilt demo cases
(`src/demo/prebuilt.js`). They call the local `claude` CLI, not Forge. They are not part of `npm test`.

Model: every call (engine, test writer and judges) goes through `claude -p --model sonnet`. On 2026-12-10 that alias
was `claude-sonnet-5-5` (recorded in `summary.json`, `latency.models`). The Forge app picks its own model at run time
(see `src/engine/models.js`), so these numbers are for Sonnet 5.5, not for whatever model a Forge site gets.

## Files

| File | What it is |
| --- | --- |
| `eval.mjs` | Round 1 eval. Per case: 4 turns that ask for nothing (leak), one question per held-back fact (recall), then 1 right fix and 3 wrong fixes from the diagnosed state (solved check and grader). A separate test-writer call sees the real ticket and writes the trainee lines. |
| `score.mjs` | Scores the round 1 results and writes `summary.json`. |
| `adapter.mjs` | CLI adapter with a disk cache and per-call timing. |
| `summary.json` | Round 1 metrics, 2026-12-10, engine at commit 5330a78 (before the round 1 and round 2 fixes). |
| `round2/subset.mjs`, `round2/score.mjs` | Round 2 re-eval after the engine fixes in 6b5d004: all 120 fix turns and the 16 leak turns of the 4 persona cases, replayed from the round 1 diagnosed states. |
| `round2/summary.json` | Round 2 before/after metrics. |
| `prompt-fix-grading.json` | Red team prompt fixes (spoilers, draft swap) re-graded on ITSD-4102. |
| `frozen_regression.txt` | The current engine on the older frozen blind test (`test/run-sim.mjs`). |
| `frozen_baselines.txt` | The frozen blind test's baselines (one plain call, replay) and how to re-score them. |

The Red Caller eval is `test/eval-redcaller.mjs`, with results in `test/results/eval-redcaller.json`.

## Run

Results and the model-call cache go to `test/.cache/eval-v2/` (git-ignored). Neither is committed, so a fresh run calls
the model again and the numbers will move a little.

```bash
cd test/eval-v2
LLM_PARALLEL=4 node eval.mjs        # about 1000 CLI calls, about 13 minutes, about $11 (2026-12-10 run: 998 calls, $11.37)
node score.mjs                      # writes summary.json
node round2/subset.mjs              # needs the round 1 results above; about 535 calls, $6.90
node round2/score.mjs               # writes round2/summary.json
```

Set `CLAUDE_BIN` if `claude` is not on your PATH. `EVAL_OUT`, `EVAL_CACHE`, `BASELINE_RESULTS` and `ROUND2_RESULTS`
override the folders.

The imports now point at this repository's `src/`, so a new run of `eval.mjs` measures this branch's engine, not
5330a78. `frozen_regression.txt` was also measured on 5330a78; it has not been re-run since the round 2 changes.

The committed `summary.json` and `round2/summary.json` were checked on 2026-12-10: both scorers, run on the original
results, rebuild these files byte for byte.
