/**
 * Turn what a person says ("dev-digest", "PR #3", "Security Reviewer") into
 * DevDigest ids. Every miss names the valid values, so the agent can retry.
 */
import { api, ToolError } from './api.js';
import type { Agent, Pull, Repo } from './types.js';

export function pickRepo(repos: Repo[], query: string): Repo {
  const q = query.trim().toLowerCase();
  const exact = repos.find((r) => r.full_name.toLowerCase() === q || r.id === query);
  if (exact) return exact;
  const byName = repos.filter((r) => r.name.toLowerCase() === q);
  if (byName.length === 1) return byName[0]!;
  const list = repos.map((r) => r.full_name).join(', ') || 'none';
  const why = byName.length > 1 ? 'is ambiguous' : 'is not in DevDigest';
  throw new ToolError(`Repo "${query}" ${why}. Use "owner/name", one of: ${list}.`);
}

export function pickPull(pulls: Pull[], number: number, repoName: string): Pull {
  const pr = pulls.find((p) => p.number === number);
  if (pr) return pr;
  const nums = pulls.map((p) => `#${p.number}`).join(', ') || 'none';
  throw new ToolError(
    `PR #${number} is not imported for ${repoName}. Known PRs: ${nums}. ` +
      'If it is new on GitHub, open the repo in the DevDigest UI to sync it.',
  );
}

export function pickAgent(agents: Agent[], query: string): Agent {
  const q = query.trim().toLowerCase();
  const agent = agents.find((a) => a.id === query || a.name.toLowerCase() === q);
  if (agent) return agent;
  const names = agents.map((a) => a.name).join(', ');
  throw new ToolError(`Agent "${query}" not found. Call list_agents; available: ${names}.`);
}

export async function resolveRepo(query: string): Promise<Repo> {
  return pickRepo(await api<Repo[]>('/repos'), query);
}

export async function resolvePull(repoQuery: string, number: number): Promise<{ repo: Repo; pull: Pull }> {
  const repo = await resolveRepo(repoQuery);
  const pulls = await api<Pull[]>(`/repos/${repo.id}/pulls`);
  return { repo, pull: pickPull(pulls, number, repo.full_name) };
}
