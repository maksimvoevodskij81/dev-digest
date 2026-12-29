"use client";

import { useTranslations } from "next-intl";
import { useMasonLabel } from "@/components/mason-decision";
import { s } from "./styles";

/** The step in words and as a bar with one part per step. Without a list (old engine) or for an unknown step: the name only. */
export function StageBar({ stages = [], current, working }: { stages?: string[]; current: string; working: boolean }) {
  const t = useTranslations("masonCommon.progress");
  const label = useMasonLabel("stage");
  const at = stages.indexOf(current);
  // `done` is the end, not a step that is still in progress
  const finished = current === "done";
  return (
    <div>
      <span key={current} style={s.label}>{label(current)}</span>
      {at >= 0 && !finished && <span style={s.count}>{t("step", { n: at + 1, total: stages.length })}</span>}
      {at >= 0 && (
        <div aria-hidden="true" style={s.bar}>
          {stages.map((x, i) => (
            <span key={x} title={label(x)} data-step={i < at || finished ? "done" : i === at ? "now" : "ahead"} style={s.part(i < at || finished ? "done" : i === at ? "now" : "ahead", working)} />
          ))}
        </div>
      )}
    </div>
  );
}
