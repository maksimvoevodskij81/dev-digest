/** Limits mirror the `WorkOwners` contract (GitHub login max 39 chars, max 50 owners). */
export const MAX_OWNER_LENGTH = 39;
export const MAX_OWNERS = 50;

export type OwnersError = "tooLong" | "tooMany";

export interface ParsedOwners {
  owners: string[];
  error: OwnersError | null;
  /** The first entry that is too long, for the message. */
  offender?: string;
}

/** One owner per line (commas also split): trim, drop blanks, dedupe (case-insensitive), validate. */
export function parseOwners(text: string): ParsedOwners {
  const seen = new Set<string>();
  const owners: string[] = [];
  for (const raw of text.split(/[\n,]/)) {
    const name = raw.trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    owners.push(name);
  }
  const offender = owners.find((o) => o.length > MAX_OWNER_LENGTH);
  if (offender) return { owners, error: "tooLong", offender };
  if (owners.length > MAX_OWNERS) return { owners, error: "tooMany" };
  return { owners, error: null };
}
