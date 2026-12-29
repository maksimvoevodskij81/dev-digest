import { Fragment } from "react";
import { githubBlobUrl } from "@/lib/github-urls";
import { s } from "./styles";

// A repo path with a line: `src/a.ts:10` or `src/a.ts:10-12`. It needs a folder, so `host.com:443` stays text.
const CODE_REF = /(?<![\w/:.@-])((?:[\w.@[\]-]+\/)+[\w.@[\]-]+\.\w+:\d{1,7}(?:-\d{1,7})?)/;

/** Mason text where each `path:line` opens the file on GitHub at the commit of the PR. Plain text when the PR is not on github.com. */
export function CodeText({ text, prUrl, sha }: { text: string; prUrl: string; sha: string }) {
  const repo = /^https:\/\/github\.com\/([\w.-]+\/[\w.-]+)\/pull\/\d+/.exec(prUrl)?.[1];
  if (!repo) return <>{text}</>;
  return (
    <>
      {/* split with one group: every odd part is a match */}
      {text.split(CODE_REF).map((part, i) => {
        if (i % 2 === 0) return <Fragment key={i}>{part}</Fragment>;
        const [file, lines] = part.split(":") as [string, string];
        const [start, end] = lines.split("-").map(Number);
        return (
          <a key={i} href={githubBlobUrl(repo, sha, file, start, end)} target="_blank" rel="noopener noreferrer" style={{ ...s.link, display: "inline", overflowWrap: "anywhere" }}>
            {part}
          </a>
        );
      })}
    </>
  );
}
