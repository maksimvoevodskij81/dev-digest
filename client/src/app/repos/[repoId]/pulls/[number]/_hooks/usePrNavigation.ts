"use client";

import { useParams, useRouter, useSearchParams } from "next/navigation";

export interface DiffFocus {
  file: string;
  line: number | null;
}

/** `?file=&line=` -> focus. Missing file -> null; a line that is not a positive integer -> null line. */
export function parseDiffFocus(search: { get(key: string): string | null }): DiffFocus | null {
  const file = search.get("file");
  if (!file) return null;
  const raw = search.get("line");
  const line = raw && /^[1-9]\d*$/.test(raw) ? Number(raw) : null;
  return { file, line };
}

export function buildPrHref(repoId: string, number: string, sp: URLSearchParams): string {
  const q = sp.toString();
  return `/repos/${repoId}/pulls/${number}${q ? `?${q}` : ""}`;
}

/** URL state of the PR page. Param/tab changes replace; opening a file in the diff pushes (Back returns). */
export function usePrNavigation() {
  const { repoId, number } = useParams<{ repoId: string; number: string }>();
  const search = useSearchParams();
  const router = useRouter();

  const setParam = (key: string, val: string | null) => {
    const sp = new URLSearchParams(search.toString());
    if (val == null) sp.delete(key);
    else sp.set(key, val);
    router.replace(buildPrHref(repoId, number, sp));
  };

  const setTab = (t: string) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", t);
    sp.delete("file");
    sp.delete("line");
    router.replace(buildPrHref(repoId, number, sp));
  };

  const openInDiff = (path: string, line: number | null) => {
    const sp = new URLSearchParams(search.toString());
    sp.set("tab", "diff");
    sp.set("file", path);
    if (line == null) sp.delete("line");
    else sp.set("line", String(line));
    router.push(buildPrHref(repoId, number, sp));
  };

  return {
    tab: search.get("tab") ?? "overview",
    traceRunId: search.get("trace"),
    focus: parseDiffFocus(search),
    setParam,
    setTab,
    openInDiff,
  };
}
