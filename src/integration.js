// What the "Use from Rovo / MCP" panel shows. Hard-coded from manifest.yml (a unit test keeps the two in step).
// No secrets: names, action keys, tool names and where an admin turns the MCP tools on.
export const INTEGRATION_INFO = Object.freeze({
  agentName: 'Ride-Along Trainer',
  actions: Object.freeze(['start-practice', 'send-practice-reply', 'practice-debrief', 'list-practice-tickets', 'weak-spots', 'queue-readiness', 'build-track']),
  mcpTools: Object.freeze(['list-practice-tickets', 'start-practice', 'send-practice-reply', 'practice-debrief', 'weak-spots', 'queue-readiness', 'build-track']),
  adminPath: 'Atlassian Administration > Apps > Sites > your site > Connected apps > Ride-Along > Tools',
});

/** {agentName, actions, mcpTools, adminPath}: fresh arrays, so a caller cannot change the constant. */
export const integrationInfo = () => ({ agentName: INTEGRATION_INFO.agentName, actions: [...INTEGRATION_INFO.actions], mcpTools: [...INTEGRATION_INFO.mcpTools], adminPath: INTEGRATION_INFO.adminPath });
