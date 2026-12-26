/** The slices of DevDigest API responses this server reads (see server/src/vendor/shared). */

export interface Repo {
  id: string;
  full_name: string;
  name: string;
}

export interface Pull {
  id: string;
  number: number;
  title: string;
}

export interface Agent {
  id: string;
  name: string;
  description: string | null;
  provider: string;
  model: string;
  enabled: boolean;
}

export interface RunSummary {
  run_id: string;
  agent_id: string;
  agent_name: string;
  status: string | null; // running | done | failed | cancelled
  error: string | null;
  cost_usd?: number | null;
  ran_at: string;
}

export interface Finding {
  severity: string;
  category: string;
  title: string;
  file: string;
  start_line: number;
  end_line: number;
  rationale: string;
  suggestion?: string | null;
  confidence: number;
  dismissed_at?: string | null;
}

export interface Review {
  id: string;
  agent_id: string;
  agent_name: string;
  run_id: string | null;
  verdict: string | null;
  summary: string | null;
  score: number | null;
  created_at: string;
  /** 'devdigest' or absent = our own agents; any other value = imported external review. */
  source?: string;
  findings: Finding[];
}

export interface Convention {
  rule: string;
  category: string;
  status: 'pending' | 'accepted' | 'rejected';
  evidence_path: string;
  evidence_line_start: number;
  evidence_line_end: number;
  confidence: number;
}

/** Slice of GET /pulls/:id/blast (BlastRadiusResponse). */
export interface BlastRadius {
  changed_symbols: { name: string; file: string; kind: string }[];
  downstream: {
    symbol: string;
    callers: { name: string; file: string; line: number }[];
    endpoints_affected: string[];
    crons_affected: string[];
  }[];
  summary: string;
  stats: { symbols: number; callers: number; endpoints: number; crons: number };
  degraded: boolean;
  reason: string | null;
  repo_id: string;
  max_callers_per_symbol: number;
}
