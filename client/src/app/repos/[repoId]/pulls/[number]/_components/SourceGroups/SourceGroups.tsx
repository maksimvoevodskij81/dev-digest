/* SourceGroups — the Findings tab list by source: DevDigest agent runs (accordions, as before)
   plus one group per external source (Copilot, Aikido, people). Copilot, aikido and human are always
   listed; those with nothing to show share one line, a failed import keeps its own block. Filters (source, decision) change cards and counts. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, EmptyState } from "@devdigest/ui";
import type { ReviewRecord } from "@devdigest/shared";
import { DEVDIGEST_SOURCE, countedFindings, isHiddenDeleted, sourceOf, type Decision } from "@/lib/external-findings";
import { useImportStatus } from "@/lib/hooks/external-findings";
import { ReviewRunAccordion } from "../ReviewRunAccordion";
import { SourceGroup } from "./_components/SourceGroup";
import { SourceFilterBar } from "./_components/SourceFilterBar";
import { FindingGroupsBlock } from "./_components/FindingGroupsBlock";
import { applyFilter, countDecisions, emptyReason, groupExternalBySource, splitReviews } from "./helpers";
import { s } from "./styles";

/** Always listed; an empty one is named in the shared quiet line (or keeps a block if its import failed). */
const ALWAYS_SOURCES = ["copilot", "aikido", "human"];

export function SourceGroups({
  reviews,
  prId,
  repoFullName,
  headSha,
  agentRunning = false,
  targetRunId = null,
  targetNonce = 0,
  importPending,
  importError,
  onImport,
}: {
  /** All reviews of the PR, newest first (agent runs and external). */
  reviews: ReviewRecord[];
  prId: string;
  repoFullName?: string | null;
  headSha?: string | null;
  /** An agent run is in progress: no "No findings yet" box. */
  agentRunning?: boolean;
  targetRunId?: string | null;
  targetNonce?: number;
  importPending?: boolean;
  importError?: string | null;
  /** Starts an import (button and retry). */
  onImport?: () => void;
}) {
  const te = useTranslations("externalFindings");
  const [sources, setSources] = React.useState<string[]>([]);
  const [decisions, setDecisions] = React.useState<Decision[]>([]);

  const nameOf = (src: string) => (te.has(`groups.${src}`) ? te(`groups.${src}`) : src);

  const externalSources = React.useMemo(() => {
    const present = groupExternalBySource(reviews).map((g) => g.source);
    return [...ALWAYS_SOURCES, ...present.filter((p) => !ALWAYS_SOURCES.includes(p))];
  }, [reviews]);
  const sourceOptions = [DEVDIGEST_SOURCE, ...externalSources].map((v) => ({ value: v, label: nameOf(v) }));

  const filtered = applyFilter(reviews, { sources, decisions });
  const agentReviews = splitReviews(filtered).agent;
  const showAgents = sources.length === 0 || sources.includes(DEVDIGEST_SOURCE);
  const visibleExternal = externalSources.filter((src) => sources.length === 0 || sources.includes(src));
  const agentCounts = countDecisions(countedFindings(agentReviews));
  const importStatus = useImportStatus(prId);
  // Sources with nothing to show (before the filter), no import running and no failed import share one line.
  const isQuiet = (src: string) =>
    !importPending &&
    // Unknown status (first load, or the request failed) must not claim "No comments".
    !importStatus.isPending &&
    !importStatus.isError &&
    !reviews.filter((r) => sourceOf(r) === src).flatMap((r) => r.findings).some((f) => !isHiddenDeleted(f)) &&
    emptyReason(src, { hasRun: true, importStatus: importStatus.data, importError: importError ?? null }) !== "import_failed";
  const quietSources = visibleExternal.filter(isQuiet);
  const lastImport = importStatus.data?.last_success_at;
  const foldDecided = decisions.length === 0;
  const hasAnyAgentReview = splitReviews(reviews).agent.length > 0;

  return (
    <div style={s.root}>
      <div style={s.toolbar}>
        <SourceFilterBar
          sourceOptions={sourceOptions}
          sources={sources}
          decisions={decisions}
          onSourcesChange={setSources}
          onDecisionsChange={setDecisions}
        />
        {onImport && (
          <Button size="sm" icon="RefreshCw" loading={importPending} disabled={importPending} onClick={onImport}>
            {te("import.button")}
          </Button>
        )}
      </div>

      <FindingGroupsBlock prId={prId} reviews={filtered} />

      {showAgents && (
        <section aria-label={te("groups.agents")}>
          <h3 style={s.groupHeading}>
            {te("groups.agents")}
            <span style={s.counts}>
              {te("counts.open", { count: agentCounts.open })}, {te("counts.accepted", { count: agentCounts.accepted })},{" "}
              {te("counts.dismissed", { count: agentCounts.dismissed })}
            </span>
          </h3>
          {!hasAnyAgentReview ? (
            agentRunning ? null : (
              <EmptyState icon="Sparkles" title={te("empty.noRun")} />
            )
          ) : (
            agentReviews.map((review, i) => (
              <ReviewRunAccordion
                key={review.id}
                review={review}
                prId={prId}
                defaultOpen={i === 0}
                foldDecided={foldDecided}
                repoFullName={repoFullName}
                headSha={headSha}
                targetRunId={targetRunId}
                targetNonce={targetNonce}
              />
            ))
          )}
        </section>
      )}

      {visibleExternal.filter((src) => !quietSources.includes(src)).map((src) => (
        <SourceGroup
          key={src}
          source={src}
          reviews={filtered.filter((r) => sourceOf(r) === src)}
          unfilteredReviews={reviews.filter((r) => sourceOf(r) === src)}
          prId={prId}
          repoFullName={repoFullName}
          headSha={headSha}
          importPending={importPending}
          importError={importError}
          onRetryImport={onImport}
          foldDecided={foldDecided}
        />
      ))}

      {quietSources.length > 0 && (
        <div style={s.quiet}>
          {te("empty.quiet", { sources: quietSources.map(nameOf).join(", ") })}
          {lastImport && ` ${te("import.lastSuccess", { time: new Date(lastImport).toLocaleString() })}`}
        </div>
      )}
    </div>
  );
}
