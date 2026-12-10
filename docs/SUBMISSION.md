# Devpost submission draft

Draft text for the Codegeist 2026 Devpost form. Every number here is in [CLAIMS.md](CLAIMS.md). Before you paste,
re-check the test counts and update "What's next" and the live-site lines after the deploy.

Category: Business Teams. Bonus: Best Atlassian MCP.

## Name

Ride-Along

## Tagline

Your team's solved JSM tickets, turned into practice customers for new agents, graded against your own KB.

## Inspiration

AI now answers the easy tickets. Those were the tickets that taught new service desk agents the job. McKinsey (July
2026) reports that a third of employers say AI has already reduced the foundational tasks juniors learn from. HDI
(July 2025) found that 75% of support organizations had notable turnover in the past year. A guide from Giva (June
2026) puts independent Tier 1 work at 4 to 8 weeks, with 10 to 15 of each new analyst's tickets reviewed every week.

So new agents meet hard tickets cold, and their first mistakes land on real customers. We wanted them to make that
first wrong fix on a replay of a ticket the team already solved, with feedback from the team's own KB.

## What it does

Ride-Along is a Forge app for Jira Service Management.

- **An AI customer from one solved ticket.** It knows only what the real customer knew. It gives a detail only when
  the trainee asks the right question. A vague question gets nothing new.
- **Grades that quote your rules.** Each reply gets a green, amber or red mark. A mistake shows "You wrote" next to the
  exact KB or SOP line it breaks. The app checks the quoted line against the page text.
- **Fix verdicts.** Propose a fix and the customer reacts: Fixed, Not fixed, Made worse, or Needs a step first.
- **Debrief.** The details you drew out, the ones you never asked for, and the real ticket beside your run.
- **Red Caller.** A help desk security drill. Some callers are social engineers who know only public facts and push
  for a password or MFA reset. Some are genuine. Reset too early and the run ends Breached; hold to the verification
  SOP and it ends Held. Refuse a verified employee and that fails too.
- **Lead pages.** Build tracks from a JQL query of solved tickets or from demo packs. Preview each AI customer. A team
  dashboard shows reps, weak spots, KB/SOP mistakes caught in practice, and who looks ready for the live queue. A lead
  confirms readiness and can overrule any grade.
- **Rovo and MCP.** The Ride-Along Coach Rovo agent runs a practice ticket in chat and tells a lead who is ready. The
  same seven tools are an MCP server, so an AI client your admin allows can do the same. A Rovo skill tells agents how
  to coach without giving the answer away.
- **One click to try.** On a fresh install, "Try a practice ticket now" opens a demo ticket at once. "Load sample team"
  fills the lead dashboard with labelled, fictional trainees.

## How we built it

- **Forge:** Custom UI (React 19, Vite) in a JSM queue page, a project page and a global page; Forge SQL for tracks,
  cases, runs and turns; Forge KVS for settings; Forge Queues for case building and practice turns; Forge LLMs for
  every model call; an install trigger and a daily cleanup trigger.
- **Rovo:** a `rovo:agent` with 7 actions, the same tools as a `rovo:mcp` server, and a `rovo:skill`.
- **The engine** splits each turn into small steps. A fact check decides which held-back facts the reply earned. If
  the reply is a fix, a solved check compares it with the real resolution. A separate call writes the customer's words
  from the persona, the earned facts and the conversation only; it never sees the ticket or the fix. A no-AI guard
  removes agent-only words. The grader runs in parallel against the KB, the SOPs and the resolution, and a no-AI check
  verifies its quote.
- **Case building** cleans personal data first (patterns, known names, one AI pass) and skips tickets with card numbers,
  IBANs or SSNs.
- **All app logic is Forge-free** (`src/service.js`) and runs in tests on `node:sqlite` with a scripted model: 81
  backend tests and 28 UI tests.

## Challenges we ran into

- **Keeping the customer honest.** One plain model call with the whole ticket gave away facts before they were asked
  for. In our blind test it was clean on 81% of turns; our split pipeline was clean on 96.9%.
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
  mattered more than a stronger model.
- Rules the grader quotes must be checked; a model will paraphrase a rule and still cite it.
- Our grader does not beat one plain model call on raw error labels. Its value is the quoted, checked rule a lead can
  trust or overrule.

## What's next

- Run on a live site with a real support team, and measure practice time and readiness against shadowing.
- Tracks that refresh from newly solved tickets, and a drill from a ticket that was reopened.
- Evaluate the Forge model choices (the fast Haiku path) the same way we evaluated Sonnet.

## Built with

Atlassian Forge, Jira Service Management, Forge SQL, Forge KVS, Forge Queues (events), Forge LLMs, Rovo agents,
Rovo MCP (`rovo:mcp`), Rovo skills, Custom UI, React, Vite, JavaScript, Node.js, node:sqlite, Vitest.

## Testing instructions (for the form)

Install, open a service project, click **Ride-Along practice** in the queue sidebar, then **Start the practice ticket**.
For the lead view, open **Team** and click **Load sample team**. Rovo and MCP steps are optional. Full steps:
[docs/JUDGE_GUIDE.md](JUDGE_GUIDE.md).
