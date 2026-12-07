/* DiffModal — line diff of an older version against the current body. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, Modal } from "@devdigest/ui";
import { computeDiff, diffStats } from "../../helpers";
import { s } from "./styles";

const SIGN = { same: " ", add: "+", del: "-" } as const;

export function DiffModal({
  fromVersion,
  fromBody,
  toVersion,
  toBody,
  onClose,
}: {
  fromVersion: number;
  fromBody: string;
  toVersion: number;
  toBody: string;
  onClose: () => void;
}) {
  const t = useTranslations("skills");
  const { lines, exact } = React.useMemo(() => computeDiff(fromBody, toBody), [fromBody, toBody]);
  const { added, removed } = React.useMemo(() => diffStats(lines), [lines]);
  return (
    <Modal
      width={920}
      title={t("versions.diffTitle", { from: fromVersion, to: toVersion })}
      subtitle={t("versions.diffSubtitle", { from: fromVersion, to: toVersion })}
      onClose={onClose}
      footer={
        <div style={s.footer}>
          <Badge color="var(--ok)" bg="var(--ok-bg)" mono>
            {t("versions.added", { count: added })}
          </Badge>
          <Badge color="var(--crit)" bg="var(--crit-bg)" mono>
            {t("versions.removed", { count: removed })}
          </Badge>
          <Button kind="secondary" onClick={onClose} style={s.close}>
            {t("versions.close")}
          </Button>
        </div>
      }
    >
      {!exact && (
        <div role="note" style={s.same}>
          {t("versions.approxDiff")}
        </div>
      )}
      {added + removed === 0 ? (
        <div style={s.same}>{t("versions.noDiff")}</div>
      ) : (
        <pre className="mono" style={s.pre} data-testid="skill-diff">
          {lines.map((l, i) => (
            <div key={i} data-kind={l.kind} style={s.line(l.kind)}>
              <span style={s.no}>{l.oldNo ?? ""}</span>
              <span style={s.no}>{l.newNo ?? ""}</span>
              <span style={s.sign}>{SIGN[l.kind]}</span>
              <span>{l.text || " "}</span>
            </div>
          ))}
        </pre>
      )}
    </Modal>
  );
}
