#!/usr/bin/env node
/**
 * devdigest-mcp — local MCP server (stdio) over the DevDigest Fastify API.
 * Started on its own (`pnpm start` here, or by Claude Code via .mcp.json);
 * the DevDigest API must already run. stdout is the protocol channel:
 * log to stderr only.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { API_URL } from './api.js';
import { registerGetBlastRadius } from './tools/get-blast-radius.js';
import { registerGetConventions } from './tools/get-conventions.js';
import { registerGetFindings } from './tools/get-findings.js';
import { registerListAgents } from './tools/list-agents.js';
import { registerRunAgentOnPr } from './tools/run-agent-on-pr.js';

const server = new McpServer(
  { name: 'devdigest', version: '0.1.0' },
  {
    instructions:
      'DevDigest is the local AI PR reviewer. Use these tools to run its reviewer agents on a pull request, ' +
      'read their findings, or get a repo\'s conventions and a PR\'s blast radius: list_agents → run_agent_on_pr → get_findings.',
  },
);

registerListAgents(server);
registerRunAgentOnPr(server);
registerGetFindings(server);
registerGetConventions(server);
registerGetBlastRadius(server);

await server.connect(new StdioServerTransport());
console.error(`devdigest-mcp ready (API ${API_URL})`);
