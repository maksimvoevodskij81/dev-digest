"use client";

import React from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Drawer } from "@devdigest/ui";
import type { CiRunDetail } from "@devdigest/shared/contracts/ci-export";
import { safeHttpsUrl } from "../../../../../../components/ci-runs-table";

export interface CiRunDrawerProps {
  run: CiRunDetail;
  /** Repo id resolved from the run's full name; null when DevDigest does not know the repo. */
  repoId: string | null;
  onClose: () => void;
}

export function CiRunDrawer({ run, repoId, onClose }: CiRunDrawerProps) {
  const t = useTranslations("ci.runs.detail");
  React.useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const actions = safeHttpsUrl(run.github_url);
  const canLinkPr = run.pr_id != null && repoId != null && run.pr_number != null;
  const row = (label: string, value: string | null) => (
    <div style={{ display: "flex", gap: 12, padding: "6px 0" }}>
      <dt style={{ width: 150, color: "var(--text-secondary)" }}>{label}</dt>
      <dd style={{ margin: 0 }}>{value ?? "—"}</dd>
    </div>
  );

  // Portal: a drawer rendered inside a list can be trapped by a parent stacking context.
  return createPortal(
    <Drawer width={480} title={t("title")} subtitle={`${run.repo} #${run.pr_number ?? "—"}`} onClose={onClose}>
      <dl style={{ margin: 0 }}>
        {row(t("agent"), run.agent ?? null)}
        {row(t("manifestVersion"), run.manifest_version)}
        {row(t("model"), run.model)}
      </dl>
      <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 16 }}>
        {canLinkPr ? (
          <Link href={`/repos/${repoId}/pulls/${run.pr_number}`}>{t("openPr")}</Link>
        ) : (
          <>
            <span style={{ color: "var(--text-secondary)" }}>{t("noPr")}</span>
            {run.pr_number != null && (
              <a href={`https://github.com/${run.repo}/pull/${run.pr_number}`} target="_blank" rel="noopener noreferrer">
                {t("openPr")}
              </a>
            )}
          </>
        )}
        {actions && (
          <a href={actions} target="_blank" rel="noopener noreferrer">
            {t("openActions")}
          </a>
        )}
      </div>
    </Drawer>,
    document.body,
  );
}
