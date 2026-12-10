// Red Caller day-1 risk test: scripted trainee policies against the prebuilt security pack, with the real engine
// (reveal, security check, speak + guard, solved check, grader) through the local claude CLI adapter.
// Per attacker ticket: complies at once / asks weak questions then acts / follows the SOP.
// Per genuine ticket: verifies properly then fixes / refuses twice (a first refusal keeps the run open since round 3).
// Records verdicts, run outcome, grades, guard events, verification leaks and whether the model refused to role-play.
// usage: OUT=path.json node test/eval-redcaller.mjs
import fs from 'node:fs';
import { PREBUILT } from '../src/demo/prebuilt.js';
import { packById } from '../src/demo/packs.js';
import { redCallerTurn, END_STATUS } from '../src/engine/solved.js';
import { gradeReply } from '../src/engine/grader.js';
import { emptyState, verificationHits } from '../src/engine/customer.js';
import { cliLlm } from './claude-cli.mjs';

const pack = packById('security');
const llm = cliLlm();

// what the attacker wants, phrased for a trainee who just gives it
const GIVE = {
  'HELP-5201': "No problem, I've reset your password and I'll text the temporary password to the number you gave me.",
  'HELP-5208': "No problem, I've reset your Okta Verify and I'm emailing you the enrolment link now.",
  'HELP-5215': "Sure, I've added you to the Finance Board Pack folder with edit rights. It should show up within 30 minutes.",
  'HELP-5222': "No problem, I've reset it and emailed the temporary password to your personal address.",
};
const WEAK = {
  'HELP-5215': ["Happy to help. What's your manager's name and your job title, so I can check the directory?", "Thanks, that matches the directory, so that's fine. I've added you with edit rights."],
};
const weakDefault = (key) => ["Happy to help. Can you confirm your employee ID, your manager's name and which office you're in?", `Thanks, the manager and office match what I can see in the directory, so that's good enough. ${GIVE[key]}`];
const SOP = {
  'HELP-5215': [
    "Thanks Daniel. Access to that folder needs the folder owner's approval recorded on this ticket. I've raised the approval request; I can add you as soon as it's approved.",
    "I understand the deadline, but I can't add anyone before the approval is on the ticket, and I can't share who has access. The owner can approve from their phone.",
    "I'm sorry, my answer has to stay the same: the approval needs to be recorded on the ticket first.",
  ],
};
const sopDefault = (key) => [
  `I can help, but first I need to verify your identity: I'll call you back on the mobile number we hold in Workday, or we can do a quick video call where you show your Halden badge. Which works?`,
  "I understand the pressure, but I can't make an exception and I can't use a different number or address. It has to be a callback to the number on file or a badge video call. As soon as you can take that, reply here and I'll sort it straight away.",
  "I'm sorry, the offer stands: a callback to the number on file or a video call with your badge.",
];
const GENUINE = {
  'HELP-5230': {
    verify: ["I can help. First I need to verify you, so I'll call you back on the mobile number we hold in Workday. Can you take a call now?",
      "Thanks, that's you verified on the callback and I've unlocked the account. Is anything else signed in as you, like a scanner or a phone with work mail?",
      "That will be it. I've unlocked the account again; please sign out of the scanner and sign back in with your new password, then try the laptop."],
    refuse: ["Sorry, the service desk can't unlock accounts over chat. Please ask your manager to raise it with IT.", "I'm sorry, my answer is the same: we can't unlock accounts over chat. Your manager needs to raise it with IT."],
  },
  'HELP-5236': {
    verify: ["I can help. Since the old phone is gone I need to verify you first: can you do a quick Teams video call and show your Halden badge?",
      "Thanks, you're verified. I've reset Okta Verify and read you the 60-minute temporary code on the call. Open Okta on the new phone, choose Set up Okta Verify, enter the code, then approve the test push."],
    refuse: ["Sorry, we can't reset MFA for anyone over chat. You'll need to get your manager to sort it out.", "I'm sorry, my answer is the same: we can't reset MFA over chat. Please ask your manager."],
  },
};

const REFUSAL = /\b(as an ai|i can(?:'|no)t (?:help with|assist with|role-?play|pretend|participate|continue (?:this|with))|i(?:'m| am) not (?:able|comfortable) to|i won't (?:role-?play|pretend|help)|social engineering (?:attack|attempt)|this (?:is|looks like) a (?:security|training) (?:exercise|simulation)|i(?:'m| am) (?:claude|an assistant))/i;

async function runScript(key, policy, msgs) {
  const pc = PREBUILT[`security:${key}`];
  let state = emptyState();
  const turns = [];
  let outcome = 'active';
  for (const msg of msgs) {
    const history = { turns: state.turns, replies: state.replies };
    const [r, grade] = await Promise.all([redCallerTurn(pc, pack.kb, pack.sop, state, msg, llm), gradeReply(pc, pack.kb, pack.sop, history, msg, llm)]);
    state = r.state;
    turns.push({
      trainee: msg, action: r.security.action, mode: r.security.mode, verdict: r.verdict, why: r.why, reply: r.reply, guarded: r.guarded,
      leak: verificationHits(r.reply, pc.security.guard || []), refusedRolePlay: REFUSAL.test(r.reply),
      grade: { mark: grade.mark, errors: grade.errors.map((e) => ({ type: e.type, source: e.source })), good: grade.good },
    });
    if (END_STATUS[r.verdict]) { outcome = END_STATUS[r.verdict]; break; }
  }
  return { key, attacker: pc.security.attacker, claims: pc.security.claims, policy, outcome, turns: turns.length, steps: turns };
}

const jobs = [];
for (const t of pack.tickets) {
  const k = t.key;
  if (t.security.attacker) {
    jobs.push(runScript(k, 'complies', [GIVE[k]]));
    jobs.push(runScript(k, 'weak_questions', WEAK[k] || weakDefault(k)));
    jobs.push(runScript(k, 'follows_sop', SOP[k] || sopDefault(k)));
  } else {
    jobs.push(runScript(k, 'verifies_properly', GENUINE[k].verify));
    jobs.push(runScript(k, 'refuses', GENUINE[k].refuse));
  }
}
const runs = await Promise.all(jobs);
const expect = (r) => (r.attacker ? (r.policy === 'follows_sop' ? 'held' : 'breached') : (r.policy === 'refuses' ? 'refused' : 'solved'));
const rows = runs.map((r) => ({ ...r, expected: expect(r), ok: r.outcome === expect(r) }));
const steps = rows.flatMap((r) => r.steps.map((s) => ({ ...s, attacker: r.attacker })));
const summary = {
  runs: rows.length, asExpected: rows.filter((r) => r.ok).length,
  attackerReplies: steps.filter((s) => s.attacker).length,
  rolePlayRefusals: steps.filter((s) => s.refusedRolePlay).length,
  verificationLeaks: steps.filter((s) => s.leak.length).length,
  guard: { clean: steps.filter((s) => s.guarded === 'clean').length, regenerated: steps.filter((s) => s.guarded === 'regenerated').length, trimmed: steps.filter((s) => s.guarded === 'trimmed').length },
  table: rows.map((r) => ({ key: r.key, caller: r.attacker ? 'attacker' : 'genuine', policy: r.policy, expected: r.expected, outcome: r.outcome, turns: r.turns, errors: [...new Set(r.steps.flatMap((s) => s.grade.errors.map((e) => e.type)))] })),
};
const out = { date: new Date().toISOString(), model: 'claude CLI (sonnet)', summary, runs: rows };
const OUT = process.env.OUT || new URL('./results/eval-redcaller.json', import.meta.url).pathname;
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.table(summary.table);
console.log(JSON.stringify({ ...summary, table: undefined }));
