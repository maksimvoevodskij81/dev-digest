import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { api } from '../api.js';
import type { Agent } from '../types.js';
import { safe } from './result.js';

export function registerListAgents(server: McpServer) {
  server.registerTool(
    'list_agents',
    {
      title: 'List DevDigest reviewer agents',
      description:
        'List the reviewer agents configured in DevDigest (name, model, enabled). ' +
        'Call this first to get a valid agent name for run_agent_on_pr.',
      inputSchema: {},
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    safe(async () => {
      const [agents, skillCounts] = await Promise.all([
        api<Agent[]>('/agents'),
        api<Record<string, number>>('/agents/skill-counts').catch(() => ({}) as Record<string, number>),
      ]);
      return agents.map((a) => ({
        name: a.name,
        id: a.id,
        enabled: a.enabled,
        model: `${a.provider}/${a.model}`,
        skills: skillCounts[a.id] ?? 0,
        description: a.description ?? undefined,
      }));
    }),
  );
}
