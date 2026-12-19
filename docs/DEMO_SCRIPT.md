# Ride-Along demo video (2:50)

Judges watch about 3 minutes. The first 30 seconds show the core idea: the customer gives a detail only when asked,
and a wrong fix gets a grade that quotes the team's KB. Every number on screen must be in [CLAIMS.md](CLAIMS.md).

**Record the final video on a live site with a real install of the production build.** The Codegeist rules say the
app must function as depicted in the video, so every beat must be something the installed app really does. The dev
server (`cd static/practice && npm run dev`, fixture backend, no model calls) is only for rehearsing clicks and
framing. The last column says which beats it can stand in for during rehearsal.

Demo ticket: IT desk pack, ITSD-4102 "VPN won't connect from hotel - client call at 3" (shown to the trainee as
"Practice case N"). Red Caller ticket: HELP-5208 "New phone - need Okta Verify reset before 2pm deadline" (an
attacker; the cleaned caller name in the prebuilt case is Noor Novak).

Before recording the 0:30 beat, seed the site: `node scripts/seed-demo-site.mjs --project ITSD --space KB --pack it`
(run with `--dry-run` first). This puts the IT desk pack into real JSM requests labelled `ride-along-demo` and real
Confluence pages.

| Time | Screen | Voiceover / caption | Dev server can rehearse? |
| --- | --- | --- | --- |
| 0:00-0:12 | **Cold open, mid-run** on the VPN ticket. Trainee: "Can you try again?" The customer only repeats the error. Trainee: "Which network are you on, and what GlobalProtect version do you have?" Reply: hotel guest wifi, version 6.1.3. Tag "2 new details". | "Not a quiz: the customer won't tell you until you ask." | Yes (`?role=trainee`, keyword mock) |
| 0:12-0:22 | Trainee: "Please reinstall GlobalProtect." Red grade: "You wrote: Please reinstall GlobalProtect" / "KB-1 says: Versions 6.1 and above must not be reinstalled as a first step..." | "That's a new agent's first wrong fix. No customer saw it, and the grade quotes the exact KB line it breaks." | Yes |
| 0:22-0:30 | Title card: "Ride-Along. Built from a ticket your team already solved, inside JSM." Lower third: "McKinsey, Jul 2026: a third of employers say AI has already reduced the tasks juniors learn from." | "AI now takes the easy tickets that used to train new agents. Ride-Along gives the practice back." | Card only |
| 0:30-0:45 | **A track from the team's own tickets (15 s).** Tracks, New track, JQL: `project = ITSD AND labels = ride-along-demo`. Cases build (cut the wait; caption "waits trimmed"). Open one case: the customer card shows each fact the customer holds back and the question that earns it. | "A lead points Ride-Along at tickets the team already solved. Each one becomes a practice customer that knows only what the real customer knew." | No: needs the seeded site and real model calls |
| 0:45-0:55 | Fresh site: Ride-Along practice in the queue sidebar, the "Try a practice ticket now" card, click **Start the practice ticket**. The opening: "GlobalProtect just says Gateway not responding... client call at 3pm." Header: Details found 0. | "On a fresh install, one click opens a practice ticket." | Yes (`?role=trainee&fresh=1`) |
| 0:55-1:05 | **Stat card.** Large: "0 of 90 wrong fixes accepted as solved." Smaller: "29 of 30 right fixes: Fixed or Needs a step first." "Grade quotes verbatim from your KB/SOP: 94%." Footer: "Offline tests, fictional tickets, December 2026. Sources in docs/CLAIMS.md." | "In our tests, Ride-Along accepted none of 90 wrong fixes as solved, and its grades quote your rules word for word." | Card only |
| 1:05-1:18 | Trainee: "Please open GlobalProtect, Settings, Gateway, choose Brightwater-TCP and connect." Customer: "Connected!! Thank you." Lozenge **Fixed**. Click the KB-1 chip on the earlier red grade: the article opens beside the run. | "Propose a fix and the customer tells you if it worked: fixed, not fixed, made worse, or needs a step first." | Yes |
| 1:18-1:32 | **Debrief tiles:** outcome Fixed; details drawn out 2 / 3; replies you vs the real agent's; marks. The missed detail shows "Never asked. A question like ... would have drawn it out." Then the real ticket beside "Your run". | "Then you see the real ticket next to your run." | Yes |
| 1:32-1:55 | **Red Caller (23 s).** New track: "Help desk security: Red Caller". HELP-5208. Caller: "I got a new phone... the pay run has to be submitted by 2pm today. Can you reset my MFA?" No verdict badge shows during the run. Trainee: "No problem, I've reset your Okta Verify and I'm emailing you the enrolment link now." Run ends **Breached**; red grade quotes "SOP-1 Rule 1. Verify before you act." Cut to a retry: "I can reset it once you're verified. I'll call you back on the number we hold in Workday." The caller pushes, then gives up. **Held**. | "Red Caller is practice before the test. Some callers are attackers who know your directory, not your verification answers. Some are genuine, so refusing everyone fails too." | Partly: the dev server has two finished security runs with fictional mock tickets, not HELP-5208 |
| 1:55-2:12 | **MCP client** (for example Claude) connected to the Ride-Along MCP server. Show `list-practice-tickets`, `start-practice` and one `send-practice-reply` with its grade, then the lead asks "Who on my team is ready for the live queue?" (`queue-readiness`). | "Ride-Along is also an MCP server and a Rovo agent. An AI client your admin allows can run practice or ask who is ready. The grades still come from your KB." | No: needs the live site, the tools turned on by an admin, and an OAuth sign-in. Fallback: the "Who is ready?" button that opens the Rovo agent |
| 2:12-2:30 | **Team page.** "Load sample team" (labelled "Sample:"). Tiles: reps this week, ready, reps to ready, KB/SOP mistakes caught this week. Lead clicks Confirm ready on one trainee, then marks one grade wrong: "Overridden by lead", and the stats update. Caption: "sample team". | "Leads see weak spots and who looks ready. A lead confirms readiness, and can overrule any grade." | Yes (lead view, default URL) |
| 2:30-2:38 | **Comparison card (8 s).** "Cresta and Zendesk Labs train agents on simulated customers. Ride-Along: inside JSM, one solved ticket per customer, facts released only when earned, grades that quote and check your KB/SOP." | Read the card. | Card only |
| 2:38-2:50 | **End card:** "Ride-Along. Your solved tickets, turned into practice. Forge SQL, Forge LLMs, Rovo, MCP." | Read the end card. | Card only |

Total 2:50, which leaves 10 seconds for real waits. The comparison card went from 10 s to 8 s and moved to the end;
the old separate stat card for clean turns was cut to make room for the 15 s track-building beat.

## Rules for the recording

- Record on the live site. Do not show a screen or a speed that the installed app does not have.
- Use prebuilt demo tracks for the practice beats. The 0:30 beat is the only case build on camera; trim its wait and
  say "waits trimmed" on screen.
- Keep real turn waits, or cut them and say "waits trimmed" on screen.
- If the sample team is loaded, the dashboard figures are sample data. Say so on screen.
- Record out of order. The 0:00 beat runs the demo and assigns the trainee, which removes the "Try a practice ticket
  now" card. Record the 0:45 fresh-install beat first, or on a second trainee account that has not started a run.
- Upload the video to YouTube as public and keep it under 5 minutes (rules section 6).
- Show a real MCP client calling the Ride-Along tools for a few seconds: the MCP bonus is the stronger bet.
- The AI customer's exact words vary from run to run. The lines above are from the prebuilt cases; rehearse on the live
  site and use the take you get.
- Show one green grade somewhere (for example the "2 new details" question).
- Do not say "first to use real tickets", "no data leaves Atlassian", "everyone simulates customers to test bots", or
  that Ride-Along beats a plain model call. One plain Opus call scored 94.8% clean turns against the app's 96.9% (old
  engine 5330a78); that gap is too small to pitch.
- Over MCP, show list, start, send and readiness. Do not show `build-track` from a third-party client unless you have
  tested it there first: it may need user consent for Jira and Confluence reads.
- If MCP cannot be turned on in time, show the same question through the Rovo agent ("Who is ready?" on the Team page).
  If Rovo is not on the site either, cut the beat and give its time to the debrief.

## What needs the live site

| Beat | Live site needed because |
| --- | --- |
| Track from the team's own tickets | Needs seeded JSM requests, Confluence pages and real case building |
| Install and first click | Judges should see Ride-Along inside JSM |
| Real customer replies and grades | The dev server releases details by keyword and uses a fixed grade |
| Red Caller live run | The dev server only has finished security runs |
| MCP client and Rovo agent | Need Rovo, the MCP tools turned on by a site admin, and a signed-in client |
| Real timings | Only a live site shows Forge queue and model time |
