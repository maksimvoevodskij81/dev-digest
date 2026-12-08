"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import { useProjectDocContent } from "@/lib/hooks/project-context";

/**
 * Read-only preview of one project document. The text is untrusted, so it goes through the
 * `Markdown` primitive (no raw HTML, no images) or a plain `<pre>`; never `dangerouslySetInnerHTML`.
 */
export function DocPreview({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context.preview");
  const [plain, setPlain] = React.useState(false);
  const q = useProjectDocContent(repoId, path);

  // React Query keeps old `data` on a refetch error, so check isError first.
  if (q.isError) {
    return <ErrorState title={t("loadError")} onRetry={() => void q.refetch()} />;
  }
  if (q.isLoading || !q.data) {
    return (
      <div role="status" aria-label={t("loading")}>
        <Skeleton />
      </div>
    );
  }
  const doc = q.data;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between" }}>
        <span className="mono" style={{ fontSize: 12, color: "var(--text-secondary)" }}>
          {doc.path} · {t("tokens", { tokens: doc.tokens })}
        </span>
        <Button size="sm" kind="ghost" onClick={() => setPlain((v) => !v)}>
          {plain ? t("showRendered") : t("showPlain")}
        </Button>
      </div>
      {doc.truncated && (
        <div role="note" style={{ fontSize: 12.5, color: "var(--warning, #b7791f)" }}>
          {t("truncated")}
        </div>
      )}
      <div
        role="region"
        tabIndex={0}
        aria-label={t("region", { path: doc.path })}
        style={{
          maxHeight: 420,
          overflow: "auto",
          padding: 12,
          border: "1px solid var(--border)",
          borderRadius: 8,
          fontSize: 13.5,
        }}
      >
        {plain ? (
          <pre className="mono" style={{ margin: 0, whiteSpace: "pre-wrap", wordBreak: "break-word" }}>
            {doc.text}
          </pre>
        ) : (
          <Markdown>{doc.text}</Markdown>
        )}
      </div>
    </div>
  );
}
