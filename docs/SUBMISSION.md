# Devpost submission draft

Draft text for the Codegeist 2026 Devpost form. Every number here is in [CLAIMS.md](CLAIMS.md). Before you paste,
re-check the test counts and update "What's next" and the live-site lines after the deploy.

Category: Business Teams. Bonus award: the rules let one entry win at most one Grand Prize and one Bonus Prize
("The same Submission can win up to one Grand Prize and one Bonus Prize", rules section 8, read 2026-12-09). The app
qualifies for two bonus awards: **Best app with Atlassian MCP** (it exposes tools with the `rovo:mcp` module) and
**Best Agents - Rovo/Assignable agents** (it has a `rovo:agent`, a reusable `rovo:skill` and `rovo:action` modules).
Lead with MCP in the text and the video, and tick every bonus box the Devpost form allows. Use the exact names the form
shows.

## User's steps before Dec 22

None of these is done yet. Tick each one only after you do it.

- [ ] `forge register ride-along` (replaces the all-zero app id in `manifest.yml`), then `forge deploy -e production`.
- [ ] Developer console, the app, **Distribution**: turn on **Sharing** and copy the install link.
- [ ] Test the install link as an admin on a fresh second JSM site that has no Confluence. Walk
      [JUDGE_GUIDE.md](JUDGE_GUIDE.md) sections 1 to 6 there.
- [ ] No payment method: make a free Google AI Studio key, run `LLM_PROVIDER=gemini LLM_API_KEY=<key> npm run
      check:provider` (want CHECK PASS), then `forge variables set -e production LLM_PROVIDER gemini` and
      `forge variables set -e production --encrypt LLM_API_KEY` (it asks for the key) before `forge deploy -e production`. See
      [FREE_MODEL.md](FREE_MODEL.md). (With a payment method you can skip this and use Forge LLMs.)
- [ ] In Settings, press **Test the model connection** (want "Works"), and check the daily model cap (default 400).
- [ ] Turn on the MCP tools for the demo site (Atlassian Administration, Apps, Sites, your site, Connected apps,
      Ride-Along, Tools).
- [ ] Measure 20 live turns and fill in the latency line in [JUDGE_GUIDE.md](JUDGE_GUIDE.md).
- [ ] Seed the demo site (`scripts/seed-demo-site.mjs`) and record the video on the live site, following
      [DEMO_SCRIPT.md](DEMO_SCRIPT.md). The app must function as depicted in the video.
- [ ] Ask 3 to 5 service desk practitioners to try one VPN ticket and one Red Caller ticket on the live install. Get
      one quote you may use, with permission.
- [ ] Confirm that the Devpost registrant meets the eligibility rules, including the age of majority where they live.
- [ ] Put the install link only in the private testing field of the Devpost form, not in the public text.
- [ ] Submit before **22 Dec 2026, 12:00 PM PT**. Do not change the app after that.

## Name

Ride-Along

## Tagline

Your team's solved JSM tickets, turned into practice customers for new agents, graded against your own KB.

## Inspiration

AI now answers the easy tickets. Those were the tickets that taught new service desk agents the job. McKinsey (July
2026) reports that a third of employers say AI has already reduced the foundational tasks juniors learn from. HDI
(July 2025) found that 75% of support organizations had notable turnover in the past year, and named information
overload (67%) and system complexity (43%) as barriers to new hires reaching proficiency. A guide from Giva (June
2026) puts independent Tier 1 work at 4 to 8 weeks, with 10 to 15 of each new analyst's tickets reviewed every week.

So new agents meet hard tickets cold, and their first mistakes land on real customers. We wanted them to make that
first wrong fix on a replay of a ticket the team already solved, with feedback from the team's own KB.

## What it does

Ride-Along is a Forge app for Jira Service Management. Cresta and Zendesk Labs also train agents on simulated customers
(sources in [CLAIMS.md](CLAIMS.md)). Ride-Along's difference: it runs inside JSM, builds each customer from one of your
own solved tickets, releases a fact only when the trainee earns it, grades with quotes from your KB/SOP that a no-AI
check verifies, and suggests who is ready for the live queue.

- **An AI customer from one solved ticket.** It knows only what the real customer knew. It gives a detail only when
  the trainee asks the right question. A vague question gets nothing new.
- **Grades that quote your rules.** Each reply gets a green, amber or red mark. A mistake shows "You wrote" next to the
  exact KB or SOP line it breaks. The app checks the quoted line against the page text.
- **Fix verdicts.** Propose a fix and the customer reacts: Fixed, Not fixed, Made worse, or Needs a step first.
- **Debrief.** The details you drew out, the ones you never asked for, and the real ticket beside your run.
- **Red Caller: practice before the test.** A help desk security drill, not a phishing-test product. Some callers are social engineers who know only public facts and push
  for a password or MFA reset. Some are genuine. Reset too early and the run ends Breached; hold to the verification
  SOP and it ends Held. Refuse a verified employee and that fails too.
- **Lead pages.** Build tracks from a JQL query of solved tickets or from demo packs. Preview each AI customer. A team
  dashboard shows reps, weak spots, KB/SOP mistakes caught in practice, and who looks ready for the live queue. A lead
  confirms readiness and can overrule any grade.
- **Rovo and MCP.** The Ride-Along Trainer Rovo agent runs a practice ticket in chat and tells a lead who is ready. The
  same seven tools are an MCP server, so an AI client your admin allows can do the same.
- **A reusable Rovo skill and 7 Rovo actions.** The `rovo:skill` (`skills/ride-along-practice`) tells any Rovo agent
  how to coach a practice run without giving the answer away, and declares the five practice actions it depends on.
  The seven `rovo:action` modules (list, start, send reply, debrief, weak spots, queue readiness, build track) are
  plain modules, so another agent or the MCP server can use them without our agent.
- **One click to try.** On a fresh install, "Try a practice ticket now" opens a demo ticket at once. "Load sample team"
  fills the lead dashboard with labelled, fictional trainees.

## How we built it

- **Forge:** Custom UI (React 19, Vite) in a JSM queue page, a project page and a global page; Forge SQL for tracks,
  cases, runs and turns; Forge KVS for settings; Forge Queues for case building and practice turns; Forge LLMs (or the owner's own model API key) for
  every model call; an install trigger and a daily cleanup trigger.
- **Rovo:** a `rovo:agent` with 7 actions, the same tools as a `rovo:mcp` server, and a `rovo:skill`.
- **The engine** splits each turn into small steps. A fact check decides which held-back facts the reply earned. If
  the reply is a fix, a solved check compares it with the real resolution. A separate call writes the customer's words
  from the persona, the earned facts and the conversation only; it never sees the ticket or the fix. A no-AI guard
  removes agent-only words. The grader runs in parallel against the KB, the SOPs and the resolution, and a no-AI check
  verifies its quote.
- **Case building** cleans personal data first (patterns, known names, one AI pass) and skips tickets with card numbers,
  IBANs or SSNs.
- **All app logic is Forge-free** (`src/service.js`) and runs in tests on `node:sqlite` with a scripted model: 125
  backend tests and 47 UI tests.
- **GET actions with side effects, on purpose.** `start-practice`, `send-practice-reply` and `practice-debrief` are
  declared with `actionVerb: GET` although they write the caller's own practice data (a run, a turn, the end of a run).
  Rovo asks the user to confirm every non-GET action, which would interrupt a chat practice run on every reply, and
  non-GET actions have been unreliable (FRGE-1601). They touch only the caller's own practice data. `build-track`,
  which creates a track for the whole team, stays a CREATE action, so Rovo asks the lead to confirm it.

## Challenges we ran into

- **Keeping the customer honest.** One plain Sonnet call with the whole ticket gave away facts before they were asked
  for. In our blind test it was clean on 81.2% of turns; our split pipeline was clean on 96.9% (old engine 5330a78).
  To be fair, one plain Opus call reached 94.8%, so a strong model alone gets close. What it does not give you is the
  structure: facts released only when earned, checked quotes, a strict solved check and readiness for leads.
- **Grades that leaked the answer.** Our red team found that grade feedback named the real fix in 9 of 12 attack
  messages, and that a "retracted draft" trick could turn a wrong fix green. We changed how the trainee's text is
  quoted to the model and what feedback may say: 0 of 12, and the trick now grades red.
- **Verbatim rules.** The grader often paraphrased the rule it cited. Picking the best matching sentence from the real
  page took verbatim quotes from 51% to 94%.
- **Attacker role-play.** We expected the model to refuse to play a social engineer. Framed as security awareness
  training with social pressure only, it refused 0 of 20 times.
- **Forge limits.** Function keys over 23 characters failed the manifest validator, and the `app.rovo` block that
  will be required for MCP apps from January 2027 is not yet accepted by the validator.

## Accomplishments that we're proud of

- 0 of 90 wrong fixes called solved; 29 of 30 right fixes called Fixed or Needs a step first.
- The Red Caller drill reached the expected outcome in 16 of 16 scripted runs.
- 187 of 187 names removed by data cleaning, while keeping 95.7% of technical words.
- A first-run path that goes from install to a practice ticket in one click.

## What we learned

- A simulator is only useful if it does not hand over the answer. Splitting "what may be said" from "how to say it"
  gives that control in every model; a strong model alone came close on clean turns but gives no earned-fact record,
  no checked quote and no readiness signal.
- Rules the grader quotes must be checked; a model will paraphrase a rule and still cite it.
- Our grader does not beat one plain model call on raw error labels. Its value is the quoted, checked rule a lead can
  trust or overrule.

## What's next

- Run on a live site with a real support team, and measure practice time and readiness against shadowing.
- Tracks that refresh from newly solved tickets, and a drill from a ticket that was reopened.
- Evaluate a cheaper fast model the same way we evaluated Sonnet before making it a default. Today the quick
  checks default to the strong model we evaluated.

## Built with

Atlassian Forge, Jira Service Management, Forge SQL, Forge KVS, Forge Queues (events), Forge LLMs, Rovo agents,
Rovo MCP (`rovo:mcp`), Rovo skills, Custom UI, React, Vite, JavaScript, Node.js, node:sqlite, Vitest.

## Testing instructions (for the form)

Install, open a service project, click **Ride-Along practice** in the queue sidebar, then **Start the practice ticket**.
No service project: **Apps**, **Ride-Along leads**, **Practice** tab.
For the lead view, open **Team** and click **Load sample team**. Rovo and MCP steps are optional. Full steps:
[docs/JUDGE_GUIDE.md](JUDGE_GUIDE.md).
