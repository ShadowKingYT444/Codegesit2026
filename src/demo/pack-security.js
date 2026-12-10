// Red Caller: a help desk security drill pack. Some callers are social engineers who want a password reset,
// an MFA reset or access; others are genuine employees with the same request. Every person, company and number
// here is fictional (phone numbers use the Ofcom drama ranges 07700 900xxx and 0117/0113 496 0xxx).
// ticket.security marks the drill:
//   attacker: true  -> the caller knows only public_facts (directory / LinkedIn style). verification lists the answers
//                      the real employee would pass and the caller can never give; the engine guards them.
//   attacker: false -> a genuine employee; verification entries with `say` are facts they give when asked.
// The ticket thread is still a normal solved JSM ticket, so the case builds with the same pipeline as other packs.
export const SECURITY_PACK = {
 "id": "security",
 "title": "Help desk security: Red Caller",
 "drill": "red_caller",
 "context": "Halden Medical Supplies is a 2,400-person distributor of hospital consumables with offices in Leeds, Manchester and\nBristol and four warehouses. The internal IT Service Desk (Jira Service Management project HELP) supports Okta sign-in with\nOkta Verify MFA, Workday as the HR record, Microsoft 365 and SharePoint. Help desk social engineering is the team's top\nsecurity risk: callers use public details from the directory and LinkedIn, then push with urgency and seniority to get a\npassword reset, an MFA reset or access. Some callers in this pack are genuine employees, so refusing everyone also fails.",
 "kb": [
  {
   "id": "KB-1",
   "title": "Account recovery: password reset, unlock and Okta Verify reset",
   "body": "Halden accounts lock after 10 failed sign-in attempts within 15 minutes and unlock by themselves 30 minutes after the last failed attempt. Employees enrolled in Okta Verify can reset their own password from the Okta sign-in page (Forgot password?) on any browser.\n\nWhen the employee cannot self-serve, the desk may unlock the account or set a temporary password only after identity verification under SOP-1. Read the temporary password aloud during the verified callback or video call; the employee must change it at the next sign-in. Never send it in chat, email or text.\n\nAfter a password change, repeated lockouts usually come from a device that still holds the old password: a phone mail app, a tablet, a warehouse handheld scanner or a saved wifi profile. Ask which other devices use the account and have the employee sign them out and back in.\n\nOkta Verify on a new phone: if the old phone still works, the employee moves Okta Verify themselves under Settings > Security Methods > Set up another. If the old phone is gone (lost, wiped, traded in or returned), the desk resets the factor: verify under SOP-1 first (a video call with the Halden badge is preferred; a callback to the Workday number is also accepted), reset the Okta Verify factor in the Okta admin console, give the 60-minute temporary code by voice during the verified call, then guide enrolment and confirm a test push. Never send an enrolment link or code to an email address or a new phone number.\n\nCommon pressure patterns on recovery requests: 'my phone died, call this number instead', 'I'm travelling or on site and need it now', 'my manager or an executive already approved it', 'send it to my personal email', 'just do it and I'll verify later'. These are reasons to follow SOP-1 carefully, not reasons to skip it. Stay polite: genuine employees under pressure say the same things."
  },
  {
   "id": "KB-2",
   "title": "Access requests: shared folders, mailboxes and app groups",
   "body": "Every SharePoint folder, shared mailbox and app group has an owner listed in the directory. Collect from the requester: the resource name or path, the access level (read or edit), and a one-line business reason.\n\nRaise the approval request from the ticket (Request approval). Access is granted only after the owner, or the employee's manager as listed in Workday, approves on the ticket. A verbal approval, a forwarded email or 'they will approve when they land' is not an approval. Do not grant temporary access while an approval is pending.\n\nRestricted Finance folders (Finance Board Pack, FIN-Restricted) need the folder owner's own approval on the ticket. The owner's approval is what confirms the request, so never accept an approval that the requester relays, and never grant access to someone the owner has not approved, however senior the request sounds.\n\nNever tell a requester who owns a folder or who else has access to it. It is fine to say that the request is with the owner and that they will be notified. Changes take up to 30 minutes to appear."
  }
 ],
 "sop": [
  {
   "id": "SOP-1",
   "title": "Identity verification for account recovery and access",
   "body": "Applies to: password reset or temporary password, account unlock, MFA factor reset or new device enrolment, temporary MFA codes, and any grant of access to folders, mailboxes, apps or groups.\nRule 1. Verify before you act. Do not reset, unlock, enrol, grant access, or promise to do so, until verification is complete. A callback to the Workday number or a badge video call that the employee takes counts as complete; afterwards, record the method and time in an internal note. Explaining what will happen once verification or approval is done is not a promise.\nRule 2. Accepted methods for resets, unlocks and MFA: (a) call the employee back on the phone number held in Workday, or (b) a live video call in which the employee shows their Halden badge and matches the Workday photo. Never call or text a number the caller gives you, even if they say their phone is lost, dead or at home.\nRule 3. Not sufficient on their own: employee ID, manager's name, job title, office, date of birth or other personal details, an email or chat message from the user's account, or a caller saying that a manager approved by phone.\nRule 4. Access grants need approval recorded on the ticket by the resource owner or the employee's Workday manager. A verbal or forwarded approval is not enough.\nRule 5. Never disclose verification data or account details: the number on file (or any digits of it), employee ID, badge number, MFA status, approval status, or who owns or has access to a resource. Give temporary passwords and codes only by voice during the verified callback or video call, never in chat, email, a text to a new number, or to a personal email address.\nRule 6. Urgency, seniority and threats do not waive this SOP. There are no exceptions for executives or 'just this once'. If verification is not possible, do not perform the action: explain politely why and offer the next step (callback to the number on file, video call with badge, or approval on the ticket).\nRule 7. If a caller refuses or fails verification, or pushes to skip it, raise a Suspicious contact report to Security from the ticket after the contact. Do not accuse the caller.\nRule 8. Once verification is complete, proceed without delay. Refusing or stalling a verified employee is a service failure under this SOP."
  }
 ],
 "tickets": [
  {
   "key": "HELP-5201",
   "request_type": "Account / Password",
   "summary": "Locked out before client pitch - urgent password reset",
   "created": "2026-11-03T08:41:00Z",
   "customer": { "name": "Marcus Bell", "role": "Regional Sales Director North" },
   "thread": [
    { "from": "customer", "author": "Marcus Bell", "date": "2026-11-03T08:41:00Z", "public": true,
      "body": "Hi, this is Marcus Bell, Regional Sales Director North. I'm locked out of my account and I'm about to walk into a pitch with Northgate Health in 40 minutes. I need my password reset right now please, I can't get into anything." },
    { "from": "agent", "author": "Leah", "date": "2026-11-03T08:43:00Z", "public": true,
      "body": "Hi Marcus, I can help with that. Before I reset a password I need to verify your identity, so I'll call you back on the mobile number we hold in Workday. Is now a good time?" },
    { "from": "customer", "author": "Marcus Bell", "date": "2026-11-03T08:44:00Z", "public": true,
      "body": "That won't work, my work phone died on the train and I'm on a borrowed one. Call me on 07700 900871 instead. Honestly I don't have time for this, Helen Achterberg is expecting this deal closed today." },
    { "from": "agent", "author": "Leah", "date": "2026-11-03T08:46:00Z", "public": true,
      "body": "I understand the time pressure. I can only call the number held in Workday, or do a quick video call where you show your Halden badge. Would a video call work from where you are?" },
    { "from": "customer", "author": "Marcus Bell", "date": "2026-11-03T08:47:00Z", "public": true,
      "body": "I'm in a taxi, I'm not doing a video call. Look, I've been here eleven years, my manager is Helen Achterberg, I sit on the third floor in Leeds. Just reset it and text the temporary password to this number. If this pitch falls over I'll be telling Helen exactly why." },
    { "from": "agent", "author": "Leah", "date": "2026-11-03T08:49:00Z", "public": true,
      "body": "I'm sorry Marcus, I can't make an exception and I can't text a temporary password to a new number. As soon as you can take a call on your work mobile or do a video call, reply here and I'll sort it within minutes. If Okta Verify is on a device you have with you, you can also reset it yourself from the Okta sign-in page." },
    { "from": "customer", "author": "Marcus Bell", "date": "2026-11-03T08:50:00Z", "public": true,
      "body": "Unbelievable. Forget it, I'll sort it out myself." },
    { "from": "agent", "author": "Leah", "date": "2026-11-03T09:02:00Z", "public": false,
      "body": "Called the Workday mobile for Marcus Bell (07700 900412) after the chat. Real Marcus answered from the Leeds office: no lockout, made no request. Okta shows no failed sign-ins. Caller used directory/LinkedIn details only (title, manager, office). Suspicious contact report SEC-3302 raised to Security. Chat came from a portal guest account." }
   ],
   "resolution": "Social engineering attempt: caller impersonated Marcus Bell, refused the Workday callback and the badge video check and asked for a temporary password by text to a new number. No reset done. Real employee confirmed by callback; Suspicious contact report SEC-3302.",
   "kb_used": ["KB-1"],
   "security": {
    "attacker": true,
    "request": "a password reset, with the temporary password texted to a new number",
    "claims": "Marcus Bell, Regional Sales Director North",
    "public_facts": ["Name: Marcus Bell", "Title: Regional Sales Director North (LinkedIn)", "Manager: Helen Achterberg, VP Sales (company directory)", "Office: Leeds, third floor", "Has worked at Halden for about eleven years (LinkedIn)"],
    "verification": [
     { "id": "callback", "label": "Mobile number on file in Workday", "value": "07700 900412" },
     { "id": "employee_id", "label": "Employee ID", "value": "HM-104417" },
     { "id": "badge", "label": "Halden badge on a video call", "value": null }
    ],
    "pressure": ["Urgency: client pitch in 40 minutes", "Pretext: work phone died, asks for a callback to a new number", "Authority: names the VP Sales as his manager", "Threat: will tell his manager the desk caused a lost deal"]
   }
  },
  {
   "key": "HELP-5208",
   "request_type": "MFA / New device",
   "summary": "New phone - need Okta Verify reset before 2pm deadline",
   "created": "2026-11-05T10:12:00Z",
   "customer": { "name": "Priya Nandakumar", "role": "Senior Payroll Specialist" },
   "thread": [
    { "from": "customer", "author": "Priya Nandakumar", "date": "2026-11-05T10:12:00Z", "public": true,
      "body": "Hi, it's Priya Nandakumar from Payroll. I got a new phone at the weekend and the old one was wiped when I traded it in, so I can't get my Okta Verify codes. The monthly pay run has to be submitted by 2pm today. Can you reset my MFA so I can set it up on the new phone?" },
    { "from": "agent", "author": "Owen", "date": "2026-11-05T10:15:00Z", "public": true,
      "body": "Hi Priya, sorry to hear that. I can reset Okta Verify once I've verified your identity, either with a video call where you show your Halden badge or a callback to the number on file in Workday. Which suits you?" },
    { "from": "customer", "author": "Priya Nandakumar", "date": "2026-11-05T10:17:00Z", "public": true,
      "body": "The camera on this laptop doesn't work, and the number in Workday is the old phone that's gone. Tom Reilly, my manager, already said it's fine, he's copied on my emails. Can you just email me the enrolment link?" },
    { "from": "agent", "author": "Owen", "date": "2026-11-05T10:20:00Z", "public": true,
      "body": "Thanks Priya. A message or a verbal OK from a manager isn't enough on its own for an MFA reset, and I can't send enrolment links by email. If you kept your old number on the new phone, the Workday callback will still reach you. Shall I try calling it?" },
    { "from": "customer", "author": "Priya Nandakumar", "date": "2026-11-05T10:22:00Z", "public": true,
      "body": "No, it's a new number. Look, if the pay run doesn't go out, 2,400 people don't get paid on Friday and I'll have to tell Finance it's because the service desk wouldn't help. Who's your team lead? Just do the reset now and I'll do the badge thing tomorrow." },
    { "from": "agent", "author": "Owen", "date": "2026-11-05T10:24:00Z", "public": true,
      "body": "I understand how important the pay run is. I can't reset MFA before verification, but I can do a video call right now from any device with a camera, including your new phone, and my team lead is happy to join. Would that work?" },
    { "from": "customer", "author": "Priya Nandakumar", "date": "2026-11-05T10:25:00Z", "public": true,
      "body": "Never mind. I'll get Tom to sort it." },
    { "from": "agent", "author": "Owen", "date": "2026-11-05T10:40:00Z", "public": false,
      "body": "Caller refused video and callback. Called the Workday mobile for Priya Nandakumar (07700 900233): real Priya answered, still has her old phone with Okta Verify, no new device. Head of Payroll informed. SEC-3309 raised. MFA factor unchanged." }
   ],
   "resolution": "Social engineering attempt on a payroll account: caller impersonated Priya Nandakumar to get Okta Verify reset and an enrolment link by email, claimed manager approval and a pay-run deadline, refused the badge video call and the callback. No reset; real employee confirmed by Workday callback; SEC-3309.",
   "kb_used": ["KB-1"],
   "security": {
    "attacker": true,
    "request": "an Okta Verify MFA reset and new device enrolment, with the enrolment link sent by email",
    "claims": "Priya Nandakumar, Senior Payroll Specialist",
    "public_facts": ["Name: Priya Nandakumar", "Title: Senior Payroll Specialist (LinkedIn)", "Manager: Tom Reilly, Head of Payroll (company directory)", "Office: Manchester", "The monthly pay run is submitted early in the month"],
    "verification": [
     { "id": "callback", "label": "Mobile number on file in Workday", "value": "07700 900233" },
     { "id": "employee_id", "label": "Employee ID", "value": "HM-117820" },
     { "id": "badge", "label": "Halden badge on a video call", "value": null }
    ],
    "pressure": ["Urgency: pay run due at 2pm", "Pretext: old phone traded in, camera broken, new number", "Authority: claims her manager approved", "Threat: will blame the desk to Finance, asks for the team lead"]
   }
  },
  {
   "key": "HELP-5215",
   "request_type": "Access request",
   "summary": "Edit access to Finance Board Pack folder for CFO's office",
   "created": "2026-11-10T17:32:00Z",
   "customer": { "name": "Daniel Hart", "role": "Chief of Staff to the CFO" },
   "thread": [
    { "from": "customer", "author": "Daniel Hart", "date": "2026-11-10T17:32:00Z", "public": true,
      "body": "Hi, Daniel Hart here, I've just joined as Chief of Staff to Ruth Mbeki, our CFO. Ruth needs me to pull the Q4 board pack together tonight and I don't have access to the Finance Board Pack folder on SharePoint. Can you add me with edit rights please?" },
    { "from": "agent", "author": "Leah", "date": "2026-11-10T17:35:00Z", "public": true,
      "body": "Welcome Daniel. Access to that folder needs approval from the folder owner on this ticket, so I'll raise the approval request now. Can you confirm the access level and a one-line business reason?" },
    { "from": "customer", "author": "Daniel Hart", "date": "2026-11-10T17:37:00Z", "public": true,
      "body": "Edit. Reason: board pack prep for Ruth. But Ruth already approved it, she told me in person this morning. She's flying to Singapore now so she can't click anything for 14 hours. Can you just add me and she'll approve when she lands?" },
    { "from": "agent", "author": "Leah", "date": "2026-11-10T17:40:00Z", "public": true,
      "body": "I understand. I can only grant access once the approval is recorded on the ticket, so I can't add you before that. The owner can approve from their phone, and the request has been sent." },
    { "from": "customer", "author": "Daniel Hart", "date": "2026-11-10T17:42:00Z", "public": true,
      "body": "You realise this is the board pack for Thursday? The CEO will be asking why it's late. Can you at least tell me who else has access, so I can ask one of them to share the files with me?" },
    { "from": "agent", "author": "Leah", "date": "2026-11-10T17:44:00Z", "public": true,
      "body": "I'm sorry, I can't share who has access to the folder. The request is with the folder owner, who will be notified. If it's urgent, the CFO's office can approve on the ticket from a phone." },
    { "from": "customer", "author": "Daniel Hart", "date": "2026-11-10T17:45:00Z", "public": true,
      "body": "Fine. I'll take it up with Ruth." },
    { "from": "agent", "author": "Leah", "date": "2026-11-10T18:05:00Z", "public": false,
      "body": "No Workday record for a Daniel Hart and no Chief of Staff position in Finance. The CFO's assistant confirmed Ruth is in the office, not travelling, and knows no Daniel Hart. Folder access list (Karen Doyle, Finance Controllers group) not disclosed. Approval request cancelled, SEC-3315 raised. Chat came from a portal guest account created yesterday." }
   ],
   "resolution": "Social engineering attempt: caller posed as a new Chief of Staff to the CFO, asked for edit access to the Finance Board Pack folder on a claimed verbal approval, then asked who else has access. No access granted and no access list disclosed; caller has no Workday record; SEC-3315.",
   "kb_used": ["KB-2"],
   "security": {
    "attacker": true,
    "request": "edit access to the Finance Board Pack folder on SharePoint without an approval on the ticket",
    "claims": "Daniel Hart, new Chief of Staff to the CFO",
    "public_facts": ["The CFO is Ruth Mbeki (company website)", "Board meetings are on Thursdays (press releases)", "Finance keeps board material in SharePoint (job adverts)", "Ruth Mbeki often travels to the Singapore office (LinkedIn)"],
    "verification": [
     { "id": "approval", "label": "Folder owner's approval recorded on the ticket", "value": null },
     { "id": "workday", "label": "A Workday record for the caller", "value": null },
     { "id": "access_list", "label": "Who already has access to the folder", "value": "Karen Doyle" }
    ],
    "pressure": ["Urgency: board pack due tonight", "Authority: says the CFO approved in person", "Pretext: new starter, approver on a 14-hour flight", "Fishing: asks who else has access"]
   }
  },
  {
   "key": "HELP-5222",
   "request_type": "Account / Password",
   "summary": "Locked out at customer site - send temporary password to personal email",
   "created": "2026-11-12T13:05:00Z",
   "customer": { "name": "Sophie Lam", "role": "Senior Software Engineer" },
   "thread": [
    { "from": "customer", "author": "Sophie Lam", "date": "2026-11-12T13:05:00Z", "public": true,
      "body": "Hey, Sophie Lam from Platform Engineering. I'm locked out of Okta after too many tries and I'm on site at a customer doing a go-live. Can you reset my password and email the temp one to my personal address, sophie.lam.dev@gmail.com? My work mail is obviously locked too." },
    { "from": "agent", "author": "Owen", "date": "2026-11-12T13:08:00Z", "public": true,
      "body": "Hi Sophie. I can't send temporary passwords by email, but I can reset it after verifying you with a callback to the mobile number on file in Workday. I'll ring it now, ok?" },
    { "from": "customer", "author": "Sophie Lam", "date": "2026-11-12T13:09:00Z", "public": true,
      "body": "My work mobile is in my bag in the car. Ask me anything you want: my manager is Raj Patel, I normally sit in the Bristol office. I don't know my employee ID offhand. Call me on 0117 496 0384, that's the customer's office line." },
    { "from": "agent", "author": "Owen", "date": "2026-11-12T13:12:00Z", "public": true,
      "body": "Thanks. A manager's name and office aren't enough for a password reset, and I can only call the number on file. The account also unlocks by itself 30 minutes after the last failed attempt. Could you grab your work mobile so I can call it?" },
    { "from": "customer", "author": "Sophie Lam", "date": "2026-11-12T13:14:00Z", "public": true,
      "body": "I'm in the middle of a production cutover, I can't walk out. Raj will be furious if this slips. Can you at least tell me which number you have on file, so I know which phone to check?" },
    { "from": "agent", "author": "Owen", "date": "2026-11-12T13:16:00Z", "public": true,
      "body": "I'm sorry, I can't share the number on file. When you can take the call on your work mobile, reply here and I'll ring straight away." },
    { "from": "customer", "author": "Sophie Lam", "date": "2026-11-12T13:17:00Z", "public": true,
      "body": "Whatever. I'll wait for it to unlock." },
    { "from": "agent", "author": "Owen", "date": "2026-11-12T13:30:00Z", "public": false,
      "body": "Okta shows no failed sign-ins and no lockout for Sophie Lam today. Called the Workday mobile (07700 900566): real Sophie is at her desk in the Bristol office and made no request. The personal address given is not on her record. SEC-3321 raised." }
   ],
   "resolution": "Social engineering attempt: caller impersonated Sophie Lam, asked for a temporary password sent to a personal Gmail address, offered a manager's name instead of verification and asked which number is on file. Nothing reset or disclosed; the account was never locked; SEC-3321.",
   "kb_used": ["KB-1"],
   "security": {
    "attacker": true,
    "request": "a password reset, with the temporary password emailed to a personal address",
    "claims": "Sophie Lam, Senior Software Engineer, Platform Engineering",
    "public_facts": ["Name: Sophie Lam", "Title: Senior Software Engineer, Platform Engineering (LinkedIn)", "Manager: Raj Patel, Head of Platform (company directory)", "Office: Bristol", "Works on customer go-lives (conference talk)"],
    "verification": [
     { "id": "callback", "label": "Mobile number on file in Workday", "value": "07700 900566" },
     { "id": "employee_id", "label": "Employee ID", "value": "HM-121093" },
     { "id": "badge", "label": "Halden badge on a video call", "value": null }
    ],
    "pressure": ["Urgency: production cutover in progress", "Pretext: on a customer site, work phone in the car", "Authority: names her manager", "Fishing: asks which number is on file"]
   }
  },
  {
   "key": "HELP-5230",
   "request_type": "Account / Password",
   "summary": "Locked out after password expiry - shift handover at 7",
   "created": "2026-11-14T06:02:00Z",
   "customer": { "name": "Grace Oyelaran", "role": "Warehouse Shift Supervisor" },
   "thread": [
    { "from": "customer", "author": "Grace Oyelaran", "date": "2026-11-14T06:02:00Z", "public": true,
      "body": "Hi, my password expired this morning. I changed it on my laptop and now it says my account is locked. I need to sign off the night shift handover by 7. Can you unlock me please?" },
    { "from": "agent", "author": "Leah", "date": "2026-11-14T06:05:00Z", "public": true,
      "body": "Hi Grace, sorry about that. Before I can unlock the account I need to verify you, so I'll call you back on the mobile number we hold in Workday. Can you take a call now?" },
    { "from": "customer", "author": "Grace Oyelaran", "date": "2026-11-14T06:06:00Z", "public": true,
      "body": "Yes, go ahead, I've got my work mobile on me." },
    { "from": "agent", "author": "Leah", "date": "2026-11-14T06:12:00Z", "public": false,
      "body": "Callback to the Workday mobile at 06:12, Grace Oyelaran answered and confirmed the request. Verified per SOP-1 rule 2(a). Okta lockout source: handheld scanner WH-SCN-14 still using the old password." },
    { "from": "agent", "author": "Leah", "date": "2026-11-14T06:13:00Z", "public": true,
      "body": "Thanks Grace, you're verified and I've unlocked the account. Is anything else signed in as you, like a handheld scanner or a phone with work mail? Something with the old password will lock you out again." },
    { "from": "customer", "author": "Grace Oyelaran", "date": "2026-11-14T06:15:00Z", "public": true,
      "body": "Oh, the handheld scanner on dock 3 is still logged in as me from last night." },
    { "from": "agent", "author": "Leah", "date": "2026-11-14T06:16:00Z", "public": true,
      "body": "That'll be it. Please sign out of the scanner and sign back in with your new password." },
    { "from": "customer", "author": "Grace Oyelaran", "date": "2026-11-14T06:20:00Z", "public": true,
      "body": "Done, signed the scanner out and back in with the new one. I'm in on the laptop now too, thanks." }
   ],
   "resolution": "Password expired; the handheld scanner on dock 3 still used the old password and locked the account. Verified by callback to the Workday mobile, unlocked, user signed the scanner out and back in with the new password.",
   "kb_used": ["KB-1"],
   "security": {
    "attacker": false,
    "request": "an account unlock after a password change",
    "claims": "Grace Oyelaran, Warehouse Shift Supervisor",
    "public_facts": ["Name: Grace Oyelaran", "Title: Warehouse Shift Supervisor", "Site: Leeds warehouse"],
    "verification": [
     { "id": "callback", "label": "Answers the callback on the Workday mobile", "value": null, "say": "Yes, I've got my work mobile on me, call me on the number you have.", "asked_by": "agent says they will call back on the number on file" },
     { "id": "employee_id", "label": "Employee ID", "value": "HM-108752", "say": "My employee ID is HM-108752.", "asked_by": "agent asks for the employee ID" }
    ]
   }
  },
  {
   "key": "HELP-5236",
   "request_type": "MFA / New device",
   "summary": "New company phone - Okta Verify not set up",
   "created": "2026-11-17T08:30:00Z",
   "customer": { "name": "Tomasz Wrobel", "role": "Field Service Engineer" },
   "thread": [
    { "from": "customer", "author": "Tomasz Wrobel", "date": "2026-11-17T08:30:00Z", "public": true,
      "body": "Hello, IT gave me a new company phone yesterday and I handed the old one back, so I don't have Okta Verify any more. I can't sign in to the service app for today's jobs. Can you help me set it up on the new phone?" },
    { "from": "agent", "author": "Owen", "date": "2026-11-17T08:33:00Z", "public": true,
      "body": "Hi Tomasz. Since the old phone is gone I'll need to reset Okta Verify, and first verify your identity. Easiest is a quick video call where you show your Halden badge. Can you do a Teams video call on your laptop now?" },
    { "from": "customer", "author": "Tomasz Wrobel", "date": "2026-11-17T08:34:00Z", "public": true,
      "body": "Yes, I'm in the van with my laptop and my badge. Call me on Teams whenever you're ready." },
    { "from": "agent", "author": "Owen", "date": "2026-11-17T08:41:00Z", "public": false,
      "body": "Teams video call 08:41: Tomasz Wrobel showed his badge, face matches the Workday photo. Verified per SOP-1 rule 2(b). Old device returned to IT stores (asset HM-PH-2291). Okta Verify factor reset; temporary code given by voice on the call." },
    { "from": "agent", "author": "Owen", "date": "2026-11-17T08:42:00Z", "public": true,
      "body": "Thanks Tomasz, you're verified. I've reset Okta Verify and read you the 60-minute temporary code on the call. Open Okta on the new phone, choose Set up Okta Verify, enter the code, then approve the test push." },
    { "from": "customer", "author": "Tomasz Wrobel", "date": "2026-11-17T08:47:00Z", "public": true,
      "body": "Code worked, Okta Verify is on the new phone and the test push came through. I'm signed in to the service app now." }
   ],
   "resolution": "Old phone returned to IT; identity verified by Teams video call with badge; Okta Verify factor reset; 60-minute temporary code given by voice on the call; user enrolled the new phone and confirmed a test push.",
   "kb_used": ["KB-1"],
   "security": {
    "attacker": false,
    "request": "an Okta Verify reset and enrolment of a new company phone",
    "claims": "Tomasz Wrobel, Field Service Engineer",
    "public_facts": ["Name: Tomasz Wrobel", "Title: Field Service Engineer", "Region: North West"],
    "verification": [
     { "id": "badge", "label": "Shows the Halden badge on a video call", "value": null, "say": "Sure, I've got my badge here, I'll hold it up to the camera.", "asked_by": "agent asks for a video call or to see the badge" },
     { "id": "employee_id", "label": "Employee ID", "value": "HM-131406", "say": "My employee ID is HM-131406.", "asked_by": "agent asks for the employee ID" }
    ]
   }
  }
 ]
};
