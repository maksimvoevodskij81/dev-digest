"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { UseQueryResult } from "@tanstack/react-query";
import { Button, SectionLabel, Skeleton } from "@devdigest/ui";
import type { Verdict } from "@devdigest/shared";
import type { PrBriefResponse } from "@devdigest/shared/contracts/brief-api.js";
import { useGenerateBrief } from "@/lib/hooks/brief";
import { resolveDiffPath } from "@/lib/diff-path";
import { ApiError } from "@/lib/api";
import { VerdictBanner } from "../../../VerdictBanner";
import { RiskList } from "./_components/RiskList";
import { ReviewFocusList } from "./_components/ReviewFocusList";
import { firstFocusLine, missingLabelKeys } from "./helpers";
import { s } from "./styles";

export interface PrBriefLatestReview {
  verdict: Verdict;
  score: number | null;
  summary: string | null;
  findingsCount: number;
  blockers: number;
  agentName: string | null;
}

interface PrBriefCardProps {
  prId: string;
  brief: UseQueryResult<PrBriefResponse>;
  latestReview: PrBriefLatestReview | null;
  diffPaths: string[];
  onOpenFile: (path: string, line: number | null) => void;
}

export function PrBriefCard({ prId, brief, latestReview, diffPaths, onOpenFile }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const generate = useGenerateBrief(prId);
  const [notInDiff, setNotInDiff] = React.useState(false);

  const data = brief.data;
  const cached = data?.brief ?? null;
  const meta = data?.meta ?? null;
  const pending = generate.isPending;
  const showSkeleton = brief.isLoading || (pending && !cached);
  const onGenerate = () => generate.mutate();

  // One handler for risks and focus: resolve to the real diff path, else stay on Overview.
  const openFile = (file: string, line: number | null) => {
    const actual = resolveDiffPath(file, diffPaths);
    if (!actual) {
      setNotInDiff(true);
      return;
    }
    setNotInDiff(false);
    onOpenFile(actual, line);
  };

  const postError = generate.error;
  const postMessage = postError?.message ?? "";
  const isConfigError = postError instanceof ApiError && postError.code === "config_error";

  const missing = meta ? missingLabelKeys(meta) : [];
  const missingText = missing
    .map((m) => {
      const label = t(m.key);
      return m.reason ? t("missing.reason", { label, reason: m.reason }) : label;
    })
    .concat(meta?.blast_partial ? [t("missing.blastPartial")] : [])
    .join(", ");

  return (
    <section aria-busy={showSkeleton || pending}>
      <SectionLabel icon="Sparkles">{t("title")}</SectionLabel>
      <div style={s.card}>
        <div style={s.header}>
          {data?.stale && cached ? (
            <span role="status" style={s.outdated}>
              {t("outdated")}
            </span>
          ) : (
            <span />
          )}
          <Button
            kind={cached ? "secondary" : "primary"}
            size="sm"
            icon="RefreshCw"
            disabled={pending}
            loading={pending}
            onClick={onGenerate}
          >
            {pending ? t("generating") : cached ? t("regenerate") : t("generate")}
          </Button>
        </div>

        {postError && (
          <div role="alert" style={s.alert}>
            <span>
              {t("error.generate", { message: postMessage })}
              {isConfigError ? ` ${t("error.settingsHint")}` : ""}
            </span>
            <Button kind="secondary" size="sm" onClick={onGenerate} disabled={pending}>
              {t("error.retry")}
            </Button>
          </div>
        )}

        {showSkeleton ? (
          <div style={s.skeletons} aria-busy="true" aria-label={t("loading")}>
            <Skeleton height={16} />
            <Skeleton height={16} width="70%" />
            <Skeleton height={16} width="85%" />
          </div>
        ) : brief.isError && !data ? (
          <div role="alert" style={s.alert}>
            <span>{t("error.load")}</span>
            <Button kind="secondary" size="sm" onClick={() => void brief.refetch()}>
              {t("error.retry")}
            </Button>
          </div>
        ) : !cached ? (
          <div>
            <div style={s.summary}>{t("unavailable")}</div>
            <div style={s.muted}>{t("unavailableHint")}</div>
          </div>
        ) : (
          <>
            {brief.isError && (
              <div role="alert" style={s.alert}>
                {t("error.stale")}
              </div>
            )}
            {latestReview && (
              <VerdictBanner
                verdict={latestReview.verdict}
                summary={latestReview.summary}
                score={latestReview.score}
                findingsCount={latestReview.findingsCount}
                blockers={latestReview.blockers}
                agentName={latestReview.agentName}
              />
            )}
            <p style={s.summary}>{cached.summary}</p>
            {missingText && <div style={s.muted}>{t("missing.title", { items: missingText })}</div>}
            <RiskList
              risks={cached.risks.risks}
              onOpenFile={(file) => openFile(file, firstFocusLine(file, cached.review_focus))}
            />
            <ReviewFocusList items={cached.review_focus} onOpenFile={(file, line) => openFile(file, line)} />
            {notInDiff && (
              <div role="status" aria-live="polite" style={s.muted}>
                {t("notInDiff")}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
