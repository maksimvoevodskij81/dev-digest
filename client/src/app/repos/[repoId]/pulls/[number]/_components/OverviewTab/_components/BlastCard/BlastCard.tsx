"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { Button, SectionLabel, Skeleton } from "@devdigest/ui";
import { blastKeys, useBlastRadius } from "../../../../../../../../../lib/hooks/blast";
import { useResyncRepoIntel } from "../../../../../../../../../lib/hooks/repo-intel";
import { SymbolImpact } from "./_components/SymbolImpact";
import { s } from "./styles";

interface BlastCardProps {
  prId: string;
}

export function BlastCard({ prId }: BlastCardProps) {
  const t = useTranslations("blast");
  const qc = useQueryClient();
  const { data, isLoading, isError } = useBlastRadius(prId);
  const resync = useResyncRepoIntel(data?.repo_id);

  const onResync = () =>
    resync.mutate(undefined, {
      onSuccess: () => qc.invalidateQueries({ queryKey: blastKeys.detail(prId) }),
    });

  const stats = data
    ? ([
        ["symbols", data.stats.symbols],
        ["callers", data.stats.callers],
        ["endpoints", data.stats.endpoints],
        ["crons", data.stats.crons],
      ] as const)
    : [];

  return (
    <section>
      <SectionLabel icon="GitBranch">{t("title")}</SectionLabel>
      <div style={s.card}>
        {isLoading ? (
          <div style={s.skeletons} aria-busy="true" aria-label={t("loading")}>
            <Skeleton height={16} />
            <Skeleton height={16} width="70%" />
          </div>
        ) : isError && !data ? (
          <div role="alert" style={s.errorText}>
            {t("error")}
          </div>
        ) : data ? (
          <>
            {isError && (
              <div role="alert" style={s.errorText}>
                {t("staleError")}
              </div>
            )}
            {data.degraded && (
              <div role="status" style={s.note}>
                <div>
                  <div style={s.noteTitle}>{t("degraded.title")}</div>
                  {data.reason && <div>{t(`reason.${data.reason}`)}</div>}
                  {resync.isSuccess && <div>{t("resyncStarted")}</div>}
                  {resync.isError && <div>{t("resyncFailed")}</div>}
                </div>
                <Button kind="secondary" size="sm" icon="RefreshCw" loading={resync.isPending} onClick={onResync}>
                  {resync.isPending ? t("resyncing") : t("resync")}
                </Button>
              </div>
            )}
            <div style={s.stats}>
              {stats.map(([key, value]) => (
                <div key={key} style={s.stat}>
                  <span style={s.statValue}>{value}</span>
                  <span style={s.statLabel}>{t(`stat.${key}`)}</span>
                </div>
              ))}
            </div>
            {data.downstream.length === 0 ? (
              <div style={s.muted}>{t("noDownstream", { count: data.stats.symbols })}</div>
            ) : (
              <ul style={s.list}>
                {data.downstream.map((impact) => (
                  <SymbolImpact key={impact.symbol} impact={impact} data={data} />
                ))}
              </ul>
            )}
            <div style={s.muted}>{t("limitNote", { max: data.max_callers_per_symbol })}</div>
          </>
        ) : null}
      </div>
    </section>
  );
}
