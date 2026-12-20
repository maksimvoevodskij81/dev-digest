/* SourceGroup — one source of external findings (Copilot, Aikido, people): heading, counts,
   import status line with retry, the finding cards and the per-source empty state. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { isHiddenDeleted } from "@/lib/external-findings";
import { useFindingAction } from "@/lib/hooks/reviews";
import { useFindingLinks, useImportStatus } from "@/lib/hooks/external-findings";
import { FindingCard } from "../../../FindingCard";
import { countDecisions, emptyReason } from "../../helpers";
import { s } from "./styles";

export function SourceGroup({
  source,
  reviews,
  unfilteredReviews,
  prId,
  repoFullName,
  headSha,
  importPending,
  importError,
  onRetryImport,
}: {
  /** Source label, e.g. "copilot". */
  source: string;
  /** Reviews of THIS source only (already filtered); may be empty. */
  reviews: ReviewRecord[];
  /** Reviews of this source before the filter; when set and different, an empty list means "no match". */
  unfilteredReviews?: ReviewRecord[];
  prId: string;
  repoFullName?: string | null;
  headSha?: string | null;
  /** True while an import runs (page-open import or retry). */
  importPending?: boolean;
  /** Message of the last failed import started in this session, if any. */
  importError?: string | null;
  /** Starts a new import; shown as a retry button when the import failed. */
  onRetryImport?: () => void;
}) {
  const te = useTranslations("externalFindings");
  const action = useFindingAction();
  const status = useImportStatus(prId);
  const links = useFindingLinks(prId);

  const sourceName = te.has(`groups.${source}`) ? te(`groups.${source}`) : source;
  // Stored findings stay visible; a deleted-on-GitHub comment nobody decided on is hidden.
  const findings = reviews.flatMap((r) => r.findings).filter((f) => !isHiddenDeleted(f));
  const counts = countDecisions(findings);
  const filterHidesAll =
    !!unfilteredReviews &&
    unfilteredReviews.flatMap((r) => r.findings).some((f) => !isHiddenDeleted(f));
  const reason = emptyReason(source, {
    hasRun: true,
    importStatus: status.data,
    importError: importError ?? null,
  });
  const failed = !importPending && reason === "import_failed";
  const lastSuccess = status.data?.last_success_at;

  let statusText: string | null = null;
  if (importPending) statusText = te("import.importing");
  else if (failed) statusText = te("import.lastFailed");
  else if (lastSuccess) statusText = te("import.lastSuccess", { time: new Date(lastSuccess).toLocaleString() });

  return (
    <section style={s.section} aria-label={sourceName}>
      <div style={s.header}>
        <h3 style={s.heading}>{te("groups.sourceHeading", { source: sourceName, count: findings.length })}</h3>
        <span style={s.counts}>
          {te("counts.open", { count: counts.open })}, {te("counts.accepted", { count: counts.accepted })},{" "}
          {te("counts.dismissed", { count: counts.dismissed })}
        </span>
      </div>
      {(statusText || failed) && (
        <div style={s.statusRow} role="status">
          {statusText && <span>{statusText}</span>}
          {failed && onRetryImport && (
            <Button size="sm" onClick={onRetryImport}>
              {te("import.retry")}
            </Button>
          )}
        </div>
      )}
      {findings.length === 0 ? (
        !importPending && (
          <div style={s.empty}>
            {filterHidesAll ? te("empty.noMatch") : te(EMPTY_KEY[reason], { source: sourceName })}
          </div>
        )
      ) : (
        <div style={s.list}>
          {findings.map((f) => (
            <FindingCard
              key={f.id}
              f={f}
              pending={action.isPending}
              repoFullName={repoFullName}
              headSha={headSha}
              links={links.data?.[f.id]}
              onAction={(act, reply) => action.mutate({ findingId: f.id, action: act, reply, prId })}
            />
          ))}
        </div>
      )}
    </section>
  );
}

const EMPTY_KEY = {
  no_run: "empty.noRun",
  no_findings: "empty.noFindings",
  nothing_imported: "empty.nothingImported",
  import_failed: "empty.importFailed",
} as const;
