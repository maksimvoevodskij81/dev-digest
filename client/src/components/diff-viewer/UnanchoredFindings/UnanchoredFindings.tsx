/* UnanchoredFindings — findings whose line is not in the rendered patch,
   shown as a separate block at the end of the file. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import { fs } from "../styles";

export function UnanchoredFindings({
  findings,
  renderFinding,
}: {
  findings: FindingRecord[];
  renderFinding: (f: FindingRecord) => React.ReactNode;
}) {
  const t = useTranslations();
  if (findings.length === 0) return null;
  return (
    <div style={fs.outsideWrap}>
      <span style={fs.outsideTitle}>{t("prReview.smartDiff.outsideDiffTitle")}</span>
      {findings.map((f) => (
        <React.Fragment key={f.id}>{renderFinding(f)}</React.Fragment>
      ))}
    </div>
  );
}
