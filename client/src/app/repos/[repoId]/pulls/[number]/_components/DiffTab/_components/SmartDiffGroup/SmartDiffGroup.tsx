"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SEV } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import type { PrFile, SmartDiffRole } from "@devdigest/shared";
import { ROLE_LABEL_KEY } from "../../constants";
import { s } from "./styles";

export function SmartDiffGroup({
  role,
  files,
  findingFiles,
  collapsed,
  reviewed,
  commenting,
  findings,
  openFile,
}: {
  role: SmartDiffRole;
  files: PrFile[];
  findingFiles: number;
  collapsed: boolean;
  /** True once at least one review exists for the PR. */
  reviewed: boolean;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Deep-link target, set only on the group that holds the file. */
  openFile?: { path: string; line: number | null } | null;
}) {
  const t = useTranslations("prReview");
  return (
    <div style={s.group} data-testid={`smart-diff-group-${role}`}>
      <div style={s.header} data-testid="smart-diff-group-header">
        <span>{t(ROLE_LABEL_KEY[role])}</span>
        <span style={s.count}>{t("smartDiff.filesCount", { count: files.length })}</span>
        {reviewed && findingFiles > 0 ? (
          <span style={s.counter} title={t("smartDiff.filesWithFindings", { count: findingFiles })}>
            <span style={s.dot(SEV.CRITICAL.c)} aria-hidden />
            <span>{t("smartDiff.withFindings", { count: findingFiles })}</span>
          </span>
        ) : null}
      </div>
      {files.length > 0 ? (
        <DiffViewer
          files={files}
          commenting={commenting}
          findings={findings}
          openFile={openFile}
          defaultOpen={collapsed ? false : undefined}
        />
      ) : null}
    </div>
  );
}
