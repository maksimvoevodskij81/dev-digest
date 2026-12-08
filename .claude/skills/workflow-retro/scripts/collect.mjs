#!/usr/bin/env node
// workflow-retro deep mode: read subagent transcripts of one Claude Code session from disk and
// print per-agent usage (tokens, cache, tool calls, duration) plus run order and max parallelism.
// The parent's usage summary can miss nested subagents; the transcripts on disk do not.
//
// Usage:
//   node collect.mjs [--session <id>] [--since <ISO time>] [--json]
// Default session: the newest *.jsonl in the project folder. Read-only.

import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, basename } from 'node:path';

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const asJson = args.includes('--json');
const since = opt('--since') ? Date.parse(opt('--since')) : 0;

const projectDir = join(homedir(), '.claude', 'projects', process.cwd().replace(/[/\\:.]/g, '-'));
if (!existsSync(projectDir)) { console.error(`No transcripts for this project: ${projectDir}`); process.exit(1); }

let session = opt('--session');
if (!session) {
  const files = readdirSync(projectDir).filter((f) => f.endsWith('.jsonl'))
    .map((f) => ({ f, t: statSync(join(projectDir, f)).mtimeMs })).sort((a, b) => b.t - a.t);
  session = files[0]?.f.replace(/\.jsonl$/, '');
}
const subDir = join(projectDir, session ?? '', 'subagents');
if (!session || !existsSync(subDir)) { console.error(`No subagents folder for session ${session}`); process.exit(1); }

const rows = [];
for (const f of readdirSync(subDir).filter((x) => x.endsWith('.jsonl'))) {
  const id = basename(f, '.jsonl');
  let meta = {};
  try { meta = JSON.parse(readFileSync(join(subDir, `${id}.meta.json`), 'utf8')); } catch { /* no meta */ }
  const r = { id, type: meta.agentType ?? '?', desc: meta.description ?? '', model: meta.model ?? '?',
    depth: meta.spawnDepth ?? 1, turns: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, tools: {}, start: Infinity, end: 0 };
  for (const line of readFileSync(join(subDir, f), 'utf8').split('\n')) {
    if (!line.trim()) continue;
    let d; try { d = JSON.parse(line); } catch { continue; }
    const ts = Date.parse(d.timestamp ?? '');
    if (ts) { r.start = Math.min(r.start, ts); r.end = Math.max(r.end, ts); }
    const m = d.message;
    if (!m || typeof m !== 'object') continue;
    if (m.model && r.model === '?') r.model = m.model;
    if (m.usage) {
      r.turns++;
      r.input += m.usage.input_tokens ?? 0; r.output += m.usage.output_tokens ?? 0;
      r.cacheRead += m.usage.cache_read_input_tokens ?? 0; r.cacheWrite += m.usage.cache_creation_input_tokens ?? 0;
    }
    if (Array.isArray(m.content)) for (const c of m.content) if (c?.type === 'tool_use') r.tools[c.name] = (r.tools[c.name] ?? 0) + 1;
  }
  if (r.end && r.start >= since) rows.push(r);
}
rows.sort((a, b) => a.start - b.start);

// Max parallelism: sweep over start/end events.
const ev = rows.flatMap((r) => [[r.start, 1], [r.end, -1]]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
let cur = 0, maxPar = 0; for (const [, d] of ev) { cur += d; maxPar = Math.max(maxPar, cur); }

const tot = rows.reduce((t, r) => ({ input: t.input + r.input, output: t.output + r.output, cacheRead: t.cacheRead + r.cacheRead,
  cacheWrite: t.cacheWrite + r.cacheWrite, turns: t.turns + r.turns }), { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, turns: 0 });
const wall = rows.length ? (Math.max(...rows.map((r) => r.end)) - rows[0].start) / 1000 : 0;
const busy = rows.reduce((s, r) => s + (r.end - r.start) / 1000, 0);

if (asJson) { console.log(JSON.stringify({ session, rows, totals: tot, maxParallel: maxPar, wallSec: wall, agentSec: busy }, null, 2)); process.exit(0); }

const k = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : String(n));
const t = (ms) => new Date(ms).toISOString().slice(11, 19);
console.log(`Session ${session} · ${rows.length} subagent runs · max parallel ${maxPar} · wall ${Math.round(wall)}s · agent time ${Math.round(busy)}s`);
console.log('| # | start | sec | agent | model | task | turns | out | cache read | cache write | tool calls |');
console.log('|---|---|---|---|---|---|---|---|---|---|---|');
rows.forEach((r, i) => {
  const tools = Object.entries(r.tools).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${n}×${c}`).join(' ');
  console.log(`| ${i + 1} | ${t(r.start)} | ${Math.round((r.end - r.start) / 1000)} | ${r.type} | ${String(r.model).replace('claude-', '')} | ${r.desc.slice(0, 40)} | ${r.turns} | ${k(r.output)} | ${k(r.cacheRead)} | ${k(r.cacheWrite)} | ${tools} |`);
});
console.log(`| | | | **total** | | | ${tot.turns} | ${k(tot.output)} | ${k(tot.cacheRead)} | ${k(tot.cacheWrite)} | |`);
