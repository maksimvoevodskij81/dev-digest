/* TraceBody — the Trace tab content: Configuration, Stats, Findings, Prompt
   assembly, Tool calls, and Raw output sections for one persisted RunTrace. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import type { RunTrace, FindingRecord } from "@devdigest/shared";
import { PROMPT_COLORS } from "../../constants";
import { droppedFromLog, formatSeconds, formatTokens } from "../../helpers";
import { formatCost } from "@/components/run-cost-badge/format";
import { WorkProfileBadge } from "@/components/work-profile-badge";
import { s } from "../../styles";
import { TraceSection } from "../TraceSection";
import { ToolCallRow } from "../ToolCallRow";
import { PromptBlock } from "../PromptBlock";
import { SkillsPromptBlock } from "./_components/SkillsPromptBlock";
import { FindingsSection } from "../FindingsSection";
import { Row, Stat } from "../atoms";
import { ProjectContextTrace } from "./_components/ProjectContextTrace";
import { s as pc } from "./_components/ProjectContextTrace/styles";
import { chipsFor } from "./_components/ProjectContextTrace/helpers";

export function TraceBody({
  trace,
  findings,
  costUsd = null,
}: {
  trace: RunTrace;
  findings: FindingRecord[];
  /** Run cost in USD; null → "—". */
  costUsd?: number | null;
}) {
  const t = useTranslations("runs");
  const stats = trace.stats;
  const chips = chipsFor(trace);
  const dropped = droppedFromLog(trace.log);
  const [openChip, setOpenChip] = React.useState<string | null>(null);
  const openChipText = chips.find((c) => c.path === openChip)?.text ?? null;
  return (
    <>
      <TraceSection icon="Settings" title={t("trace.configuration")}>
        <div style={s.configList}>
          <Row label={t("trace.config.model")}>
            <span className="mono" style={s.configModel}>
              {trace.config.model}
            </span>
          </Row>
          <Row label={t("trace.config.provider")}>
            <span className="mono" style={s.configProvider}>
              {trace.config.provider ?? "—"}
            </span>
          </Row>
          {(trace.config.profile === "work" ||
            (trace.config.profile === "personal" && trace.config.remapped_from)) && (
            <Row label={t("workProfile.row")}>
              <WorkProfileBadge
                profile={trace.config.profile}
                provider={trace.config.provider}
                model={trace.config.model}
                remappedFrom={trace.config.remapped_from}
              />
            </Row>
          )}
          <Row label={t("trace.config.memoryPulled")}>
            <span>{t("trace.config.items", { count: trace.memory_pulled.length })}</span>
          </Row>
          <Row label={t("trace.config.specsRead")}>
            <div style={s.specsWrap}>
              {chips.length === 0 ? (
                <span style={s.specsNone}>{t("trace.config.none")}</span>
              ) : (
                chips.map((c, i) =>
                  c.text != null && c.tokens != null ? (
                    <button
                      key={`${i}:${c.path}`}
                      type="button"
                      className="mono"
                      style={pc.chip}
                      aria-expanded={openChip === c.path}
                      aria-label={t(openChip === c.path ? "trace.projectContext.chipClose" : "trace.projectContext.chipLabel", {
                        path: c.path,
                        count: c.tokens,
                      })}
                      onClick={() => setOpenChip((o) => (o === c.path ? null : c.path))}
                    >
                      {c.path} · {t("trace.projectContext.tokens", { count: c.tokens })}
                    </button>
                  ) : (
                    <span key={`${i}:${c.path}`} className="mono" style={s.spec}>
                      {c.path}
                    </span>
                  ),
                )
              )}
              {openChipText != null && (
                <pre className="mono" style={{ ...pc.pre, width: "100%" }} data-testid="config-doc-text">
                  {openChipText}
                </pre>
              )}
            </div>
          </Row>
        </div>
      </TraceSection>

      <TraceSection
        icon="Gauge"
        title={t("trace.stats")}
        right={
          <Badge color="var(--ok)" bg="var(--ok-bg)" icon="Check">
            {stats.grounding}
          </Badge>
        }
      >
        <div style={s.statsRow}>
          <Stat label={t("trace.stat.duration")} val={formatSeconds(stats.duration_ms)} />
          <Stat label={t("trace.stat.tokens")} val={formatTokens(stats.tokens_in, stats.tokens_out)} />
          <Stat label={t("trace.stat.cost")} val={formatCost(costUsd)} />
          <Stat label={t("trace.stat.findings")} val={stats.findings} />
        </div>
      </TraceSection>

      {dropped.length > 0 && (
        <TraceSection icon="AlertOctagon" title={t("trace.grounding.title")}>
          <div>{t("trace.grounding.summary", { grounding: stats.grounding })}</div>
          <ul data-testid="grounding-dropped">
            {dropped.map((d, i) => (
              <li key={i}>
                {t("trace.grounding.dropped", { title: d.title, reason: d.reason })}
              </li>
            ))}
          </ul>
        </TraceSection>
      )}

      <FindingsSection findings={findings} />

      <TraceSection icon="FileText" title={t("trace.promptAssembly")} defaultOpen={false}>
        <PromptBlock label={t("trace.prompt.system")} text={trace.prompt_assembly.system} color={PROMPT_COLORS.system} />
        {/* Only when the run had active skills (null/empty → no block). */}
        {trace.prompt_assembly.skills?.trim() && (
          <SkillsPromptBlock text={trace.prompt_assembly.skills} color={PROMPT_COLORS.skills} />
        )}
        {trace.prompt_assembly.memory != null && (
          <PromptBlock label={t("trace.prompt.memory")} text={trace.prompt_assembly.memory} color={PROMPT_COLORS.memory} />
        )}
        {trace.prompt_assembly.repo_map != null && (
          <PromptBlock label={t("trace.prompt.repoMap")} text={trace.prompt_assembly.repo_map} color={PROMPT_COLORS.repoMap} />
        )}
        {trace.project_context ? (
          <ProjectContextTrace docs={trace.project_context} color={PROMPT_COLORS.specs} />
        ) : trace.prompt_assembly.specs != null && (
          <PromptBlock label={t("trace.prompt.specs")} text={trace.prompt_assembly.specs} color={PROMPT_COLORS.specs} />
        )}
        {trace.prompt_assembly.callers != null && (
          <PromptBlock label={t("trace.prompt.callers")} text={trace.prompt_assembly.callers} color={PROMPT_COLORS.callers} />
        )}
        <PromptBlock label={t("trace.prompt.user")} text={trace.prompt_assembly.user} color={PROMPT_COLORS.user} />
      </TraceSection>

      <TraceSection
        icon="Wrench"
        title={t("trace.toolCalls")}
        right={<Badge color="var(--text-muted)">{trace.tool_calls.length}</Badge>}
      >
        {trace.tool_calls.length === 0 ? (
          <span style={s.noToolCalls}>{t("trace.noToolCalls")}</span>
        ) : (
          trace.tool_calls.map((tc, i) => <ToolCallRow key={i} tc={tc} />)
        )}
      </TraceSection>

      <TraceSection icon="Code" title={t("trace.rawOutput")} defaultOpen={false}>
        <pre className="mono" style={s.rawPre}>
          {trace.raw_output || "—"}
        </pre>
      </TraceSection>
    </>
  );
}
