"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { safeHttpsUrl } from "@/components/ci-runs-table";
import { SECRET_NAME } from "../../helpers";
import type { Wizard } from "../../useExportWizard";
import { s } from "../../styles";

export function InstallStep({ w }: { w: Wizard }) {
  const t = useTranslations("ci.exportWizard");
  const done = w.result;
  const prUrl = safeHttpsUrl(done?.data.pr_url);
  const check = done?.data.installation.check_name ?? w.meta?.check_name ?? "";

  return (
    <div style={s.body}>
      <div style={s.card}>
        <strong>{t("installCardTitle")}</strong>
        <span style={s.hint}>{t("installCardBody", { repo: w.repo, count: w.files.length })}</span>
      </div>

      {!done && (
        <div style={s.actions}>
          <Button kind="primary" icon="GitPullRequest" disabled={w.installing} loading={w.pendingAction === "open_pr"} onClick={() => w.install("open_pr")}>
            {w.pendingAction === "open_pr" ? t("installing") : (w.installError ? t("installStep.retry") : t("installStep.openPr"))}
          </Button>
          <Button kind="secondary" disabled={w.installing} loading={w.pendingAction === "files"} onClick={() => w.install("files")}>
            {w.pendingAction === "files" ? t("installing") : t("installStep.downloadZip")}
          </Button>
        </div>
      )}

      {w.installError && (
        <div role="alert" style={s.error}>
          {t("installStep.error", { message: w.installError })}
        </div>
      )}

      {done && (
        <>
          <div style={s.ok}>{done.action === "open_pr" ? t("installStep.prOpened") : t("installStep.zipReady")}</div>
          {prUrl && (
            <a href={prUrl} target="_blank" rel="noopener noreferrer">
              {t("installStep.viewPr")}
            </a>
          )}
          <div style={s.card}>
            <strong>{t("nextSteps.title")}</strong>
            <span>{t("nextSteps.reviewPr")}</span>
            <span>{t("nextSteps.addSecret", { key: SECRET_NAME })}</span>
            <span>{t("nextSteps.merge")}</span>
            <span>{t("nextSteps.requiredCheck", { check })}</span>
            <span style={s.hint}>{t("nextSteps.blockNote")}</span>
          </div>
        </>
      )}
    </div>
  );
}
