// Ids of the documents a grade can cite: demo KB articles (KB-1), SOPs (SOP-2) and Confluence pages on Jira tracks
// (PAGE-<page id>). One pattern for the engine (verbatim sources, prompts) and the UI (source chips), which mirrors
// DOC_ID_PATTERN. Matching is case-insensitive; compare ids in upper case.
export const DOC_ID_PATTERN = '\\b(?:KB|SOP|PAGE)-\\d+\\b';
/** Global, case-insensitive: use with String.match / replace (never .test or .exec, which keep lastIndex state). */
export const DOC_ID_RE = new RegExp(DOC_ID_PATTERN, 'gi');
/** The document ids cited in a text, upper case, in order, without repeats. */
export const docIds = (text) => [...new Set((String(text || '').match(DOC_ID_RE) || []).map((x) => x.toUpperCase()))];
