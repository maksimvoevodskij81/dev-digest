export class NotFoundError extends Error {}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchRepoStars(
  owner: string,
  name: string,
  opts: { retries?: number; baseDelayMs?: number } = {},
): Promise<number> {
  const retries = opts.retries ?? 3;
  const baseDelayMs = opts.baseDelayMs ?? 500;
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const res = await fetch(`https://api.github.com/repos/${owner}/${name}`);
    if (res.status === 404) throw new NotFoundError(`${owner}/${name} not found`);
    if (res.ok) {
      const body = (await res.json()) as { stargazers_count: number };
      return body.stargazers_count;
    }
    lastError = new Error(`GitHub responded ${res.status}`);
    if (attempt < retries) await sleep(baseDelayMs * 2 ** attempt);
  }
  throw lastError;
}
