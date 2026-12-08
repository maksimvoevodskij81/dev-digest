import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { api, TOOL_TIMEOUT_MS, ToolError } from '../api.js';
import { compactReview } from '../format.js';
import { pickAgent, resolvePull } from '../resolve.js';
import type { Agent, Review, RunSummary } from '../types.js';
import { safe } from './result.js';

const POLL_MS = 3_000;
const SAFETY_MS = 5_000; // answer before the client's own tool timeout fires

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export function registerRunAgentOnPr(server: McpServer) {
  server.registerTool(
    'run_agent_on_pr',
    {
      title: 'Run a DevDigest review on a PR',
      description:
        'Run one DevDigest reviewer agent on a pull request and wait for the verdict ' +
        '(usually 20-90 s, costs one LLM run). Returns the findings when done.',
      inputSchema: {
        repo: z.string().describe('Repository as "owner/name" (or just "name" if unique)'),
        pr_number: z.number().int().positive().describe('Pull request number on GitHub, e.g. 3'),
        agent: z.string().describe('Agent name from list_agents, e.g. "Security Reviewer"'),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true },
    },
    safe(async ({ repo, pr_number, agent }) => {
      const { repo: r, pull } = await resolvePull(repo, pr_number);
      const target = pickAgent(await api<Agent[]>('/agents'), agent);
      if (!target.enabled) throw new ToolError(`Agent "${target.name}" is disabled. Enable it in DevDigest or pick another.`);

      const started = await api<{ runs: { run_id: string }[] }>(`/pulls/${pull.id}/review`, {
        method: 'POST',
        body: { agentId: target.id },
      });
      const runId = started.runs[0]?.run_id;
      if (!runId) throw new ToolError('DevDigest did not start a run. Check the API log.');

      const deadline = Date.now() + TOOL_TIMEOUT_MS - SAFETY_MS;
      let run: RunSummary | undefined;
      while (Date.now() < deadline) {
        await sleep(POLL_MS);
        run = (await api<RunSummary[]>(`/pulls/${pull.id}/runs`)).find((x) => x.run_id === runId);
        if (run && run.status !== 'running') break;
      }

      const where = `${r.full_name}#${pr_number}`;
      if (!run || run.status === 'running') {
        return { status: 'running', run_id: runId, pr: where, next: `Still running. Call get_findings with run_id "${runId}" in a minute.` };
      }
      if (run.status !== 'done') {
        throw new ToolError(`Run ${runId} ${run.status}: ${run.error ?? 'no error text'}. Retry, or try another agent.`);
      }
      const review = (await api<Review[]>(`/pulls/${pull.id}/reviews`)).find((x) => x.run_id === runId);
      if (!review) throw new ToolError(`Run ${runId} finished but stored no review. Open the run trace in DevDigest.`);
      return { status: 'done', pr: where, cost_usd: run.cost_usd ?? null, ...compactReview(review) };
    }),
  );
}
