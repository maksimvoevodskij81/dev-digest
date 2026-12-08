import type {
  ChatMessage,
  Intent,
  ReviewFocusItem,
  Risk,
  SmartDiffRole,
} from '@devdigest/shared';
import type { BlastDegradedReason } from '@devdigest/shared/contracts/blast.js';
import type { BriefDropped, BriefMissingSource } from '@devdigest/shared/contracts/brief-api.js';
import type { ResolvedProjectDoc } from '@devdigest/shared/contracts/project-context.js';

/** Inclusive new-side line range of one hunk. */
export interface HunkRange {
  start: number;
  end: number;
}

export interface FileHunks {
  headers: string[];
  ranges: HunkRange[];
  /** `+c` of the first header (even when count is 0). null = the file has no hunk at all. */
  firstNewStart: number | null;
}

export interface BriefFileFact {
  path: string;
  role: SmartDiffRole;
  additions: number;
  deletions: number;
  hunks: FileHunks;
}

export interface BriefBlastCaller {
  name: string;
  file: string;
  line: number;
}

export interface BriefBlastFact {
  partial: boolean;
  summary: string;
  changedSymbols: { name: string; file: string; kind: string }[];
  /** Callers per symbol, in rank order. */
  downstream: { symbol: string; callers: BriefBlastCaller[]; endpoints: string[]; crons: string[] }[];
  reason: BlastDegradedReason | null;
}

export interface BriefSpecFact {
  path: string;
  text: string;
  tokens: number;
}

export interface BriefLinkedIssue {
  number: number;
  title: string;
  body: string;
}

export interface BriefFacts {
  title: string;
  description: string | null;
  linkedIssue: BriefLinkedIssue | null;
  intent: Intent | null;
  blast: BriefBlastFact | null;
  files: BriefFileFact[];
  specs: BriefSpecFact[];
  /** Every spec resolution outcome (attached and skipped). */
  resolvedSpecs: ResolvedProjectDoc[];
  missing: BriefMissingSource[];
}

export interface GroundingIndex {
  /** Normalized changed path -> hunks. */
  changed: Map<string, FileHunks>;
  /** Changed-symbol files + caller files of this blast response (normalized). */
  blastFiles: Set<string>;
}

export interface BriefPrompt {
  messages: ChatMessage[];
  inputTokens: number;
  truncated: string[];
  droppedSpecPaths: string[];
}

export interface GroundedBrief {
  summary: string;
  risks: Risk[];
  review_focus: ReviewFocusItem[];
  dropped: BriefDropped;
}

export interface BriefLog {
  prId: string;
  headSha: string;
  provider: string;
  model: string;
  calls: 1;
  attempts: number;
  inputTokens: number;
  maxRequestTokens: number;
  budgetTokens: number;
  tokensIn: number;
  tokensOut: number;
  costUsd: number | null;
  truncated: string[];
  missing: BriefMissingSource[];
  dropped: BriefDropped;
  ok: boolean;
  error?: string;
}
