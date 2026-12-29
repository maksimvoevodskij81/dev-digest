import type { BlastCaller, DownstreamImpact } from '@devdigest/shared/contracts/brief.js';
import type { BlastDegradedReason, BlastRadiusResponse } from '@devdigest/shared/contracts/blast.js';
import { MAX_CALLERS_PER_SYMBOL } from '../repo-intel/constants.js';
import type { BlastCallerRow, BlastResult, IndexState } from '../repo-intel/types.js';

export type BlastIndexState = Pick<IndexState, 'status' | 'lastIndexedSha' | 'degradedReason'>;

export interface BuildBlastInput {
  blast: BlastResult;
  state: BlastIndexState;
  repoId: string;
  repoFullName: string;
  headSha: string;
}

export function resolveDegraded(
  blast: BlastResult,
  state: BlastIndexState,
): { degraded: boolean; reason: BlastDegradedReason | null } {
  if (blast.degraded) {
    const reason: BlastDegradedReason =
      state.degradedReason ?? (state.status === 'failed' ? 'index_failed' : (blast.reason ?? 'no_data'));
    return { degraded: true, reason };
  }
  if (state.status === 'partial') return { degraded: true, reason: 'index_partial' };
  return { degraded: false, reason: null };
}

interface Group {
  symbol: string;
  rows: BlastCallerRow[];
  maxRank: number;
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort();
}

export function buildBlastResponse(input: BuildBlastInput): BlastRadiusResponse {
  const { blast, state, repoId, repoFullName, headSha } = input;

  // Rule 1: files that declare each changed symbol.
  const declaringFiles = new Map<string, Set<string>>();
  for (const s of blast.changedSymbols) {
    const set = declaringFiles.get(s.name) ?? new Set<string>();
    set.add(s.file);
    declaringFiles.set(s.name, set);
  }

  // Rule 2: group by viaSymbol, rank desc then line asc, dedupe, cap.
  const bySymbol = new Map<string, BlastCallerRow[]>();
  for (const c of blast.callers) {
    if (declaringFiles.get(c.viaSymbol)?.has(c.file)) continue;
    const list = bySymbol.get(c.viaSymbol) ?? [];
    list.push(c);
    bySymbol.set(c.viaSymbol, list);
  }

  const groups: Group[] = [];
  for (const [symbol, list] of bySymbol) {
    const sorted = [...list].sort((a, b) => b.rank - a.rank || a.line - b.line);
    const seen = new Set<string>();
    const rows: BlastCallerRow[] = [];
    for (const row of sorted) {
      const key = `${row.file}\u0000${row.symbol}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
      if (rows.length >= MAX_CALLERS_PER_SYMBOL) break;
    }
    if (rows.length === 0) continue;
    groups.push({ symbol, rows, maxRank: rows[0]!.rank });
  }

  // A changed file with endpoints of its own affects them, callers or not. They go to its class, or to its first symbol.
  const ownFacts = new Map<string, string[]>();
  for (const file of new Set(blast.changedSymbols.map((s) => s.file))) {
    const facts = blast.factsByFile?.[file];
    if (!facts || facts.endpoints.length + facts.crons.length === 0) continue;
    const inFile = blast.changedSymbols.filter((s) => s.file === file);
    const symbol = (inFile.find((s) => s.kind === 'class') ?? inFile[0]!).name;
    ownFacts.set(symbol, [...(ownFacts.get(symbol) ?? []), file]);
    if (!groups.some((g) => g.symbol === symbol)) groups.push({ symbol, rows: [], maxRank: 0 });
  }

  // Rule 4: only symbols with callers or endpoints of their own, sorted by max rank, caller count, name.
  groups.sort(
    (a, b) => b.maxRank - a.maxRank || b.rows.length - a.rows.length || a.symbol.localeCompare(b.symbol),
  );

  // Rule 3: endpoints / crons per group from factsByFile.
  const allEndpoints = new Set<string>();
  const allCrons = new Set<string>();
  const downstream: DownstreamImpact[] = groups.map((g) => {
    const endpoints = new Set<string>();
    const crons = new Set<string>();
    for (const file of [...g.rows.map((r) => r.file), ...(ownFacts.get(g.symbol) ?? [])]) {
      const facts = blast.factsByFile?.[file];
      facts?.endpoints.forEach((e) => endpoints.add(e));
      facts?.crons.forEach((c) => crons.add(c));
    }
    endpoints.forEach((e) => allEndpoints.add(e));
    crons.forEach((c) => allCrons.add(c));
    const callers: BlastCaller[] = g.rows.map((r) => ({ name: r.symbol, file: r.file, line: r.line }));
    return {
      symbol: g.symbol,
      callers,
      endpoints_affected: sortedUnique(endpoints),
      crons_affected: sortedUnique(crons),
    };
  });

  // Rules 5-7.
  const changed_symbols = blast.changedSymbols.map((s) => ({ name: s.name, file: s.file, kind: s.kind }));
  const stats = {
    symbols: changed_symbols.length,
    callers: downstream.reduce((n, d) => n + d.callers.length, 0),
    endpoints: allEndpoints.size,
    crons: allCrons.size,
  };
  const { degraded, reason } = resolveDegraded(blast, state);
  const summary =
    `${count(stats.symbols, 'symbol')} changed, ${count(stats.callers, 'caller')}, ` +
    `${count(stats.endpoints, 'endpoint')}, ${count(stats.crons, 'cron')}` +
    (degraded && reason ? ` (index: ${reason})` : '');

  return {
    changed_symbols,
    downstream,
    summary,
    stats,
    degraded,
    reason,
    repo_id: repoId,
    repo_full_name: repoFullName,
    // Rule 9.
    commit_sha: state.lastIndexedSha || headSha,
    max_callers_per_symbol: MAX_CALLERS_PER_SYMBOL,
  };
}

/** "1 caller", "2 callers" — summary text only, the numbers stay in `stats`. */
function count(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
