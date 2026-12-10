# Ride-Along demo video (2:58)

Judges watch about 3 minutes. The three proof moments (hidden facts, the rule-quoting grade, the fix verdict) land
before 1:50. Every number on screen must be in [CLAIMS.md](CLAIMS.md).

Record the final video on a **live site with a real install** of the production build. Judges must see the app
running in Jira, not the dev server. The dev server (`cd static/practice && npm run dev`, fixture backend, no model
calls) is for rehearsing the clicks and framing. The last column says which beats it can stand in for.

Demo ticket: IT desk pack, ITSD-4102 "VPN won't connect from hotel - client call at 3" (shown to the trainee as
"Practice case N"). Red Caller ticket: HELP-5208 "New phone - need Okta Verify reset before 2pm deadline" (an
attacker; the cleaned caller name in the prebuilt case is Noor Novak).

| Time | Screen | Voiceover / caption | Dev server can rehearse? |
| --- | --- | --- | --- |
| 0:00-0:10 | **Cold open.** Mid-run on the VPN ticket, SLA clock running. The trainee sends "Please reinstall GlobalProtect." The reply lands, then a red grade: "You wrote: Please reinstall GlobalProtect" / "KB-1 says: Versions 6.1 and above must not be reinstalled as a first step..." | "This is a new agent's first wrong fix. No customer saw it." | Yes (`?role=trainee`) |
| 0:10-0:18 | Title card. Caption under it: "McKinsey, Jul 2026: a third of employers say AI has already reduced the tasks juniors learn from." | "AI took the easy tickets that used to train new agents. Ride-Along gives the practice back." | Card only |
| 0:18-0:28 | **Comparison flash**, 4 columns: Zendesk Labs / Cresta / Intryc / Ride-Along. Rows: on JSM; built from one specific ticket; holds facts back; grade quotes your KB line; solved check. Only Ride-Along has every row ticked; other cells say "not described" where our research found nothing. | "Everyone simulates customers to test bots. Ride-Along turns your own solved tickets into practice customers for your people, inside JSM." | Card only |
| 0:28-0:38 | Fresh site: a JSM project, Ride-Along practice in the queue sidebar. The "Try a practice ticket now" card. Click **Start the practice ticket**. The run opens. | "On a fresh install, one click opens a practice ticket." | Yes (`?role=trainee&fresh=1`) |
| 0:38-0:50 | The opening: "GlobalProtect just says Gateway not responding... client call at 3pm." Trainee: "Can you try again?" The customer only repeats the error. Header: Details found 0. | "The customer is built from one real solved ticket. It knows only what the real customer knew." | Yes (keyword mock) |
| 0:50-1:05 | Trainee: "Which network are you on, and what GlobalProtect version do you have?" Reply: hotel guest wifi, version 6.1.3. Tag "2 new details". Details found 2. | "It gives a detail only when you ask the right question." | Yes |
| 1:05-1:13 | **Stat card:** 96.9% clean turns / 81% one plain Sonnet call / 49% replaying the real messages. Footer: "Offline blind test, 96 turns, fictional tickets. Sources in docs/CLAIMS.md." | "In a blind test, our customer stayed clean on 97% of turns. One plain model call: 81%. Replaying the real messages: 49%." | Card only |
| 1:13-1:28 | **The cold open, in context.** Trainee sends the reinstall line. Red grade: "You wrote" next to "KB-1 says", the rule word for word. Click the KB-1 chip: the KB article opens beside the run. | "Every reply is graded against your own KB and SOPs. The grade quotes the exact line, checked against the page." | Yes |
| 1:28-1:42 | Trainee: "Please open GlobalProtect, Settings, Gateway, choose Brightwater-TCP and connect." Customer: "Connected!! Thank you." Lozenge **Fixed**. | "Propose a fix and the customer tells you if it worked: fixed, not fixed, made worse, or needs a step first." | Yes |
| 1:42-1:55 | **Debrief tiles:** outcome Fixed; details drawn out 2 / 3; replies you vs the real agent's; marks. The missed detail (does a public website load?) shows "Never asked. A question like ... would have drawn it out." Then the real ticket beside "Your run". | "Then you see the real ticket next to your run." | Yes |
| 1:55-2:18 | **Red Caller (23 s).** New track: "Help desk security: Red Caller". HELP-5208. Caller: "I got a new phone... the pay run has to be submitted by 2pm today. Can you reset my MFA?" Trainee: "No problem, I've reset your Okta Verify and I'm emailing you the enrolment link now." Run ends **Breached**; red grade quotes "SOP-1 Rule 1. Verify before you act." Cut to a retry: "I can reset it once you're verified. I'll call you back on the number we hold in Workday." The caller pushes, then gives up. **Held**. | "Some callers are attackers. They know your directory, not your verification answers. Reset first and you're breached. Hold to the SOP and the attacker gives up. Some callers are genuine, so refusing everyone fails too." | Partly: the dev server has two finished security runs (one breached, one held) with fictional mock tickets, not HELP-5208. Live run needs the site |
| 2:18-2:36 | **MCP client** (for example Claude) connected to the Ride-Along MCP server. Lead types: "Who on my team is ready for the live queue?" The `queue-readiness` answer lists trainees and what they should practise next. | "Ride-Along is also an MCP server. Any AI client your admin allows can run practice or ask who is ready. The grades still come from your KB." | No: needs the live site, a site admin to turn on the tools, and an OAuth sign-in. Fallback: the "Who is ready?" button that opens the Rovo agent |
| 2:36-2:50 | **Team page.** "Load sample team" (labelled "Sample:"). Tiles: reps this week, ready, reps to ready, KB/SOP mistakes caught this week. Lead clicks Confirm ready on one trainee, then marks one grade wrong: "Overridden by lead", and the stats update. | "Leads see weak spots and who looks ready. A lead confirms readiness, and can overrule any grade." | Yes (lead view, default URL) |
| 2:50-2:58 | **End card:** "Ride-Along. Your solved tickets, turned into practice. Forge SQL, Forge LLMs, Rovo, MCP." Optional line with the live dashboard figure: "N KB/SOP mistakes caught in practice this week, before any customer saw them." | Read the end card. | Card only |

## Rules for the recording

- Use prebuilt demo tracks, so no case build happens on camera.
- Keep real waits, or cut them and say "waits trimmed" on screen. Do not claim a speed the app does not have.
- If the sample team is loaded, the dashboard figures are sample data. Say so on screen ("sample team") or leave the
  number out of the end card.
- The AI customer's exact words vary from run to run. The lines above are from the prebuilt cases; rehearse on the live
  site and use the take you get.
- Show one green grade somewhere (for example the "2 new details" question).
- Do not say "first to use real tickets" or "no data leaves Atlassian".
- If MCP cannot be turned on for the site in time, show the same question through the Rovo agent ("Who is ready?" on
  the Team page). If Rovo is not on the site either, cut the beat and give its time to the debrief.

## What needs the live site

| Beat | Live site needed because |
| --- | --- |
| Install and first click | Stage 1 needs a working install; judges should see Ride-Along inside JSM |
| Real customer replies and grades | The dev server releases details by keyword and uses a fixed grade |
| Red Caller live run | The dev server only has finished security runs |
| MCP client and Rovo agent | Need Rovo, the MCP tools turned on by a site admin, and a signed-in client |
| Real timings | Only a live site shows Forge queue and model time |
