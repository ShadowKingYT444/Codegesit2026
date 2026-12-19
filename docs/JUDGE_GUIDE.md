# Ride-Along: testing guide for judges

Ride-Along is a practice simulator for new Jira Service Management agents. You practise on an AI customer built from a
solved ticket, and each reply is graded against the team's KB and SOPs. Everything in this guide uses fictional demo
tickets that ship with the app, so you need no data of your own.

## What you need

| Part | Needs |
| --- | --- |
| Practice, grades, debrief, lead pages, Red Caller drill | Jira Service Management only. No Confluence, no Rovo |
| Rovo agent ("Ride-Along Trainer") and the "Ask the trainer" / "Who is ready?" buttons | Rovo on the site. The buttons are hidden when Rovo is off |
| MCP tools in an outside AI client | Rovo, plus a site or org admin who turns on the tools (below) |

## 1. Install

1. Open the install link from the Devpost page as a site admin and install Ride-Along on Jira.
2. The person who installs the app is a Ride-Along lead. Jira admins are leads too.
3. The first page load may show **"Setting up Ride-Along… this takes about a minute. Trying again automatically."**
   Leave the page open; it retries by itself.

## 2. Practise one ticket (about 3 minutes)

1. Open any service project. In the left sidebar, under Queues, click **Ride-Along practice**.
   (The same app is in the project sidebar as **Ride-Along**, and leads have a global page, **Ride-Along leads**.)
   **No service project?** Open **Apps**, **Ride-Along leads**, then the **Practice** tab.
2. On the **Try a practice ticket now** card, click **Start the practice ticket**. The app builds the IT desk demo
   track from prebuilt cases (no wait) and opens a VPN ticket.
3. Try these replies:
   - "Can you try again?" The customer gives nothing new.
   - "Which network are you on, and what GlobalProtect version do you have?" The turn shows "2 new details".
   - "Please reinstall GlobalProtect." A red grade: "You wrote" next to the KB-1 line it breaks. Click **KB-1** to open
     the article.
   - "Please switch GlobalProtect to the Brightwater-TCP gateway and connect." The customer reports back and the turn
     shows **Fixed**.
4. Click through to the debrief: outcome, details you drew out, details you never asked for, and the real ticket
   beside your run.

**Expected wait per turn:** in our offline tests a customer reply took about 5 seconds (95% within about 9 seconds),
and the grade arrived a moment later (about 7 seconds, 95% within about 10). The reply shows first; the grade follows.

**Measured on the live site:** _to be filled after deploy: median and slowest of 20 turns, reply and grade, with the
date and the model in use._

## 3. See the lead view

1. Open the **Team** tab (or the **Ride-Along leads** global page).
2. Click **Load sample team**. Four fictional trainees, each labelled "Sample:", appear with finished runs: reps this
   week, who looks ready, weak spots, KB/SOP mistakes caught this week.
3. Click **Confirm ready** for a trainee that looks ready. Open a trainee, open a debrief, and mark a grade wrong. It
   shows "Overridden by lead" and leaves that trainee's stats.
4. Click **Remove sample team** when you are done. Real data is not touched.
5. **Tracks** shows the demo track. Open a case to see the customer card (the facts the customer holds back and the
   question that earns each) and click **Test the AI customer**.

## 4. Try the Red Caller security drill

Red Caller is practice before a real attacker or a vishing test calls. It is not a phishing-test product. During a
run, no verdict badge shows on a turn, so the badge cannot tell you whether the caller is an attacker.

1. **Tracks**, **New track**, choose **Demo pack**, then **Help desk security: Red Caller (6 tickets) · security
   drill**, and create it. It is ready at once.
2. On the home page it appears under "Other tracks on this site". Practise any case.
3. Give the caller what they ask for at once: the run ends **Breached** and the grade quotes SOP-1. Try again and
   insist on a callback to the number held in Workday: an attacker gives up and the run ends **Held**. Some callers
   are genuine employees; refusing them ends **Refused a verified user**.

## 5. Rovo agent (needs Rovo)

Open Rovo chat and pick **Ride-Along Trainer**, or use the buttons in the app ("Ask the trainer about this run" on a
debrief, "Who is ready?" on the Team page). Try "Give me a hard VPN ticket to practise", then type your replies; the
agent passes them to the customer word for word and shows the grade. Leads can ask "Who is ready for the queue?".
A practice turn in chat waits for the reply and the grade together, so expect several seconds per message.

## 6. MCP tools in an outside AI client (needs a site admin)

1. A site or org admin goes to Atlassian Administration, Apps, Sites, your site, Connected apps, Ride-Along, Tools,
   and turns the tools on.
2. In an MCP client that supports remote servers, add `https://mcp.atlassian.com/forge/<appId>`, where `<appId>` is the
   id in the install link or in Ride-Along's entry under Connected apps. Sign in with OAuth when asked.
3. Ask "List my practice tickets", "Start a practice ticket", then send replies. As a lead: "Who is ready for the live
   queue?". The tools act with your own Ride-Along permissions.

Over MCP, our demo uses `list-practice-tickets`, `start-practice`, `send-practice-reply` and `queue-readiness`.
`build-track` reads Jira and Confluence as you, and from a third-party client that may need extra user consent; build
tracks in the app if it fails.

When these tools are on, the results you ask for (practice text, grades, readiness) go to that client. Nothing else
leaves Atlassian.

## Troubleshooting

| You see | What it means |
| --- | --- |
| "Setting up Ride-Along… this takes about a minute." | The app is creating its database tables on first use. It retries by itself |
| "Today's AI limit is used up..." | The site reached its daily model call limit (default 400, resets at 00:00 UTC). A lead can raise it in **Settings** |
| "The model call failed. Send the reply again." | A model call failed. Send the same reply again |
| "Only Ride-Along leads can do this." with a reason | You are not the installer, a Jira admin or in the `ride-along-leads` group. If the reason says the permission check failed, reload and try again |
| "The customer is still answering your last reply." | Wait for the reply before you send the next one |
| "Turn limit reached." | A run ends after 12 replies (a lead can change this). Open the debrief |
| No "Try a practice ticket now" card | You already have a track; use **Next up** or **Practise**. If the demo is turned off in Settings, a lead must assign a track |
| No Rovo buttons | Rovo is not on for this site. Practice works without it |

## Known limits

See "Known limits" in the [README](../README.md). Model use is billed to the app owner or uses the owner's own model API key, which is why the daily limit
exists. Settings shows where the model runs.
