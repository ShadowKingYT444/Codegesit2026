// Forge handlers for the Rovo actions (also the MCP tools). The logic is in ../actions.js.
// The caller comes only from the platform context (context.principal.accountId, or context.accountId where the
// platform puts it there). Never from the payload: an MCP client controls the payload, so a payload account id would
// let it act as someone else.
import { forgeService } from '../forge.js';
import { AppError } from '../service.js';
import * as A from '../actions.js';

let loggedKeys = false;
const safe = (fn) => async (payload, context) => {
  if (!loggedKeys) { loggedKeys = true; console.log(`action context keys: ${A.contextKeys(context)}`); } // names only, never values
  const me = A.callerOf(context);
  if (!me) return 'Ride-Along could not tell who is asking, so it did nothing. Sign in to your Atlassian site and try again.';
  try { return await fn(await forgeService({ userContext: true }), me, payload || {}); }
  catch (e) { return e instanceof AppError ? e.message : `Ride-Along could not do that: ${e.message}`; }
};

export const startPractice = safe(A.startPractice);
export const weakSpots = safe(A.weakSpots);
export const queueReadiness = safe(A.queueReadiness);
export const buildTrack = safe(A.buildTrack);
export const listPracticeTickets = safe(A.listPracticeTickets);
export const sendPracticeReply = safe(A.sendPracticeReply);
export const practiceDebrief = safe(A.practiceDebrief);
