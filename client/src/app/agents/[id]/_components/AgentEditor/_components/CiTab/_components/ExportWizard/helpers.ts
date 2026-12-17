import type { CiPostAs } from "@devdigest/shared/contracts/ci-export";

export type RuleId = "permissions" | "pullRequestTarget" | "unpinnedAction" | "eventInRun" | "secretLiteral" | "headCheckout";

export const SECRET_NAME = "OPENROUTER_API_KEY";
export const RUNNER_ENTRY = ".devdigest/runner/index.js";

const SECRET_PATTERNS = [/sk-or-[A-Za-z0-9_-]{10,}/, /ghp_[A-Za-z0-9]{20,}/, /github_pat_[A-Za-z0-9_]{20,}/, /AKIA[0-9A-Z]{16}/];

const stripComment = (l: string) => l.replace(/\s#.*$/, "").replace(/^\s*#.*$/, "");
const indentOf = (l: string) => l.length - l.trimStart().length;

/** Top-level `permissions:` as a key -> value map; null = block missing or not a map (e.g. write-all). */
function readPermissions(lines: string[]): Record<string, string> | null {
  const i = lines.findIndex((l) => /^permissions:/.test(l));
  if (i < 0) return null;
  const inline = stripComment(lines[i]!).replace(/^permissions:\s*/, "").trim();
  const out: Record<string, string> = {};
  if (inline) {
    if (!inline.startsWith("{")) return null;
    for (const part of inline.replace(/[{}]/g, "").split(",")) {
      const [k, v] = part.split(":").map((x) => x.trim());
      if (k && v) out[k] = v;
    }
    return out;
  }
  for (const l of lines.slice(i + 1)) {
    if (l.trim() === "") continue;
    if (indentOf(l) === 0) break;
    const m = /^\s+([\w-]+):\s*(\S+)/.exec(stripComment(l));
    if (m) out[m[1]!] = m[2]!;
  }
  return out;
}

/** An expression that puts event text or a branch name on the line. */
const EVENT_EXPR = /\$\{\{(?:(?!\}\}).)*\bgithub(?:\.|\[['"])(?:event|head_ref|base_ref)\b/;
const KEY_FROM_SECRETS = /^\$\{\{\s*secrets\.OPENROUTER_API_KEY\s*\}\}$/;
const BASE_REF = /^\s*ref:.*\b(?:base\.sha|base\.ref|base_ref)\b/;

/** Text-only security lint (AC-8). Names the rules that the text breaks; never blocks. */
export function lintWorkflow(text: string, postAs: CiPostAs): RuleId[] {
  const lines = text.split("\n");
  const hits = new Set<RuleId>();

  const expected: Record<string, string> = { contents: "read" };
  if (postAs !== "none") expected["pull-requests"] = "write";
  const perms = readPermissions(lines);
  const keys = perms ? Object.keys(perms) : [];
  if (!perms || keys.length !== Object.keys(expected).length || keys.some((k) => perms[k] !== expected[k])) {
    hits.add("permissions");
  }

  // Every checkout needs a base ref: without `ref:` a pull_request job checks out the PR's own code.
  const code = lines.map(stripComment);
  const checkouts = code.filter((l) => /\buses:\s*["']?actions\/checkout@/.test(l)).length;
  if (code.filter((l) => BASE_REF.test(l)).length < checkouts) hits.add("headCheckout");

  // Event text is matched on the raw line: inside `run` text a ` #` is shell text, so it hides nothing.
  let runIndent: number | null = null; // inside a `run: |` block
  for (const raw of lines) {
    const l = stripComment(raw);
    if (SECRET_PATTERNS.some((p) => p.test(raw))) hits.add("secretLiteral");
    if (/^\s+permissions:/.test(l)) hits.add("permissions"); // a job-level block overrides the top-level one
    if (/\bpull_request_target\b/.test(l)) hits.add("pullRequestTarget");

    const key = /^\s*OPENROUTER_API_KEY:\s*(.*)$/.exec(l);
    if (key && !KEY_FROM_SECRETS.test(key[1]!.trim().replace(/^(["'])(.*)\1$/, "$2"))) hits.add("secretLiteral");

    const uses = /^\s*(?:-\s+)?uses:\s*(\S+)/.exec(l);
    if (uses && !uses[1]!.startsWith("./") && !/@[0-9a-f]{40}\s+#\s*\S/.test(raw)) hits.add("unpinnedAction");

    if (runIndent !== null) {
      if (l.trim() === "" || indentOf(raw) > runIndent) {
        if (EVENT_EXPR.test(raw)) hits.add("eventInRun");
        continue;
      }
      runIndent = null;
    }
    const run = /^(\s*)(?:-\s+)?run:\s*(.*)$/.exec(l);
    if (run) {
      if (/^[|>][+-]?$/.test(run[2]!.trim())) runIndent = indentOf(raw) + (/^\s*-\s/.test(raw) ? 2 : 0);
      else if (EVENT_EXPR.test(raw)) hits.add("eventInRun");
    }
  }
  return [...hits];
}

export function formatBytes(n: number): string {
  return n < 1024 ? `${n} B` : `${(n / 1024).toFixed(1)} KB`;
}

export function zipBlob(base64: string): Blob {
  const bin = atob(base64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new Blob([bytes], { type: "application/zip" });
}

export function downloadZip(base64: string, filename: string): void {
  const url = URL.createObjectURL(zipBlob(base64));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
