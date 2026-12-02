/* ConventionsHeader — "Conventions in <repo>", scan summary, "K of M accepted",
   Run Scan / Re-scan and Create skill (enabled once ≥ 1 convention is accepted). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { ConventionScan } from "@devdigest/shared/contracts/conventions";
import { scanDate } from "./helpers";
import { s } from "./styles";

export function ConventionsHeader({
  repoName,
  scan,
  accepted,
  total,
  scanning,
  onScan,
  onCreate,
}: {
  repoName: string;
  scan: ConventionScan | null | undefined;
  accepted: number;
  total: number;
  scanning: boolean;
  onScan: () => void;
  onCreate: () => void;
}) {
  const t = useTranslations("conventions");
  const format = useFormatter();
  const when = scanDate(scan?.scanned_at);
  const scanLabel = scanning ? t("page.scanning") : scan ? t("page.rescan") : t("page.runScan");

  return (
    <div style={s.header}>
      <div style={s.headerText}>
        <h1 style={s.h1}>
          {t("page.headingPrefix")}
          <span className="mono" style={s.repo}>
            {repoName}
          </span>
        </h1>
        <p style={s.subtitle}>
          {scan && when
            ? t("page.scanSummary", { count: scan.sample_count, ago: format.relativeTime(when, new Date()) })
            : t("page.subtitle")}
        </p>
        {scan && scan.dropped_count > 0 && (
          <p style={s.dropped}>{t("page.droppedSummary", { count: scan.dropped_count })}</p>
        )}
      </div>
      {total > 0 && (
        <span style={s.accepted} aria-live="polite">
          {t.rich("page.acceptedSummary", {
            accepted,
            total,
            b: (chunks) => <b style={s.acceptedNum}>{chunks}</b>,
          })}
        </span>
      )}
      <Button kind="secondary" icon="RefreshCw" onClick={onScan} loading={scanning}>
        {scanLabel}
      </Button>
      <Button
        kind="primary"
        icon="Sparkles"
        onClick={onCreate}
        disabled={accepted < 1 || scanning}
        title={accepted < 1 ? t("page.createSkillHint") : undefined}
      >
        {t("page.createSkill")}
      </Button>
    </div>
  );
}
