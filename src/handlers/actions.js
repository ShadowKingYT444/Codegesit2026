// Forge handlers for the Rovo actions (also the MCP tools). The logic is in ../actions.js.
// The caller is always context.principal.accountId, set by the platform. Never take it from the payload: an MCP
// client controls the payload, so a payload account id would let it act as someone else.
import { forgeService } from '../forge.js';
import { AppError } from '../service.js';
import * as A from '../actions.js';

const safe = (fn) => async (payload, context) => {
  const me = context?.principal?.accountId;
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
