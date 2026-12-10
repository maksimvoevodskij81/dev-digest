/* EvalCompareModal - two runs side by side (design 04): metric deltas, case and config
   changes, bounded prompt diff, Promote. Esc closes; focus returns to the opener. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal } from "@devdigest/ui";
import type { EvalCompareView } from "@devdigest/shared/contracts/eval-pipeline.js";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { useEvalCompare, usePromoteEvalRun } from "@/lib/hooks";
import { formatDelta, formatValue, lineDiff, versionOf } from "./helpers";
import { SkillLiftSection } from "./_components/SkillLiftSection";
import { s } from "./styles";
import { RunCostText } from "../eval-metrics";

export interface EvalCompareModalProps {
  baseRunId: string;
  headRunId: string;
  onClose: () => void;
  /** Called after a successful promote (e.g. to refresh the host view). */
  onPromoted?: () => void;
}

type Target = "base" | "head";

export function EvalCompareModal({ baseRunId, headRunId, onClose, onPromoted }: EvalCompareModalProps) {
  const t = useTranslations("eval");
  const { data, isLoading, error } = useEvalCompare(baseRunId, headRunId);
  const promote = usePromoteEvalRun();
  const [target, setTarget] = React.useState<Target>("head");
  const [confirming, setConfirming] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);
  const promoteRef = React.useRef<HTMLButtonElement>(null);

  // Remember the opener (the Compare button), move focus in, give it back on unmount.
  React.useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    rootRef.current?.querySelector<HTMLElement>("button")?.focus();
    return () => opener?.focus?.();
  }, []);

  const closeConfirm = () => {
    setConfirming(false);
    queueMicrotask(() => promoteRef.current?.focus());
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape" && !confirming && !promote.isPending) onClose();
  };

  const run = data ? data[target] : null;
  const isCurrent = data ? data.is_current[target] : false;
  const subtitle = data ? `${data.base.prompt_version_label} → ${data.head.prompt_version_label}` : "";

  const doPromote = async () => {
    if (!run) return;
    await promote.mutateAsync(run.id);
    setConfirming(false);
    onPromoted?.();
    onClose();
  };

  return (
    <>
      <div ref={rootRef} onKeyDown={onKeyDown}>
        <Modal
          width={900}
          title={subtitle ? `${t("compare.title")} · ${subtitle}` : t("compare.title")}
          onClose={onClose}
          footer={
            data && (
              <div style={s.footer}>
                <div role="radiogroup" aria-label={t("compare.promoteConfirm")} style={s.radios}>
                  {(["base", "head"] as const).map((k) => (
                    <label key={k}>
                      <input
                        type="radio"
                        name="promote-target"
                        checked={target === k}
                        onChange={() => setTarget(k)}
                      />{" "}
                      {data[k].prompt_version_label}
                    </label>
                  ))}
                </div>
                <PromoteButton
                  ref={promoteRef}
                  data={data}
                  target={target}
                  disabled={isCurrent}
                  onClick={() => setConfirming(true)}
                />
                {isCurrent && <span style={s.hint}>{t("compare.alreadyCurrent")}</span>}
              </div>
            )
          }
        >
          <div style={s.body}>
            {isLoading && <div role="status">…</div>}
            {error && <div role="alert">{error instanceof Error ? error.message : String(error)}</div>}
            {data && <CompareBody data={data} />}
          </div>
        </Modal>
      </div>
      {confirming && run && (
        <ConfirmDeleteModal
          tone="primary"
          title={t("compare.promoteConfirm")}
          body={run.prompt_version_label}
          confirmLabel={promoteLabel(t, data!, target)}
          cancelLabel={t("caseEditor.cancel")}
          pending={promote.isPending}
          onConfirm={doPromote}
          onCancel={closeConfirm}
        />
      )}
    </>
  );
}

type T = ReturnType<typeof useTranslations>;

function promoteLabel(t: T, data: EvalCompareView, target: Target): string {
  const run = data[target];
  const version = versionOf(run.prompt_version_label);
  return run.owner_kind === "skill" ? t("compare.promoteSkill", { version }) : t("compare.promote", { version });
}

const PromoteButton = React.forwardRef<
  HTMLButtonElement,
  { data: EvalCompareView; target: Target; disabled: boolean; onClick: () => void }
>(function PromoteButton({ data, target, disabled, onClick }, ref) {
  const t = useTranslations("eval");
  return (
    <button
      ref={ref}
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        padding: "7px 13px",
        borderRadius: 6,
        border: "1px solid transparent",
        fontSize: 13,
        fontWeight: 500,
        color: "#fff",
        background: "var(--accent, #2f6feb)",
        opacity: disabled ? 0.5 : 1,
        cursor: disabled ? "not-allowed" : "pointer",
      }}
    >
      {promoteLabel(t, data, target)}
    </button>
  );
});

function CompareBody({ data }: { data: EvalCompareView }) {
  const t = useTranslations("eval");
  const metrics = [
    { key: "recall", label: t("dashboard.metrics.recall"), kind: "ratio", from: data.base.metrics.recall, to: data.head.metrics.recall, delta: data.deltas.recall },
    { key: "precision", label: t("dashboard.metrics.precision"), kind: "ratio", from: data.base.metrics.precision, to: data.head.metrics.precision, delta: data.deltas.precision },
    { key: "grounding", label: t("dashboard.metrics.citationAccuracy"), kind: "ratio", from: data.base.metrics.grounding_pass_rate, to: data.head.metrics.grounding_pass_rate, delta: data.deltas.grounding_pass_rate },
    { key: "cost", label: t("dashboard.table.cost"), kind: "cost", from: data.base.cost_usd, to: data.head.cost_usd, delta: data.deltas.cost_usd },
  ] as const;
  const outcome = (o: string) => (o === "absent" ? t("compare.absent") : t(`runs.outcome.${o as "pass" | "fail" | "error"}`));
  const changed = data.case_changes.filter((c) => c.base !== c.head);

  return (
    <>
      {!data.same_case_set && (
        <div role="alert" style={s.warning}>
          {t("compare.differentCaseSets")}
        </div>
      )}
      {data.skill && <SkillLiftSection skill={data.skill} />}
      <section aria-label={t("compare.deltas")}>
        <h3 style={s.heading}>{t("compare.deltas")}</h3>
        <div style={s.cards}>
          {metrics.map((m) => (
            <div key={m.key} style={s.card}>
              <div style={s.cardLabel}>{m.label}</div>
              <div style={s.cardValues}>
                {/* cost: "≥ $x" with a hint when a run has only a partial cost */}
                <span style={s.oldValue}>{m.kind === "cost" ? <RunCostText run={data.base} /> : formatValue(m.from, m.kind)}</span>
                <span aria-hidden="true">→</span>
                <span style={s.newValue}>{m.kind === "cost" ? <RunCostText run={data.head} /> : formatValue(m.to, m.kind)}</span>
                <span style={s.delta}>{formatDelta(m.delta, m.kind)}</span>
              </div>
            </div>
          ))}
        </div>
      </section>
      {changed.length > 0 && (
        <section>
          <h3 style={s.heading}>{t("compare.caseChanges")}</h3>
          <ul style={s.list}>
            {changed.map((c) => (
              <li key={c.case_id}>
                {c.case_name}: {outcome(c.base)} → {outcome(c.head)}
              </li>
            ))}
          </ul>
        </section>
      )}
      {data.config_changes.length > 0 && (
        <section>
          <h3 style={s.heading}>{t("compare.configChanges")}</h3>
          <ul style={s.list}>
            {data.config_changes.map((c) => (
              <li key={c.field}>
                {c.field}: {c.base} → {c.head}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 style={s.heading}>{t("compare.promptDiff")}</h3>
        <PromptDiff base={data.prompt_base} head={data.prompt_head} />
      </section>
    </>
  );
}

/** All prompt text is rendered as React text nodes (never HTML). */
function PromptDiff({ base, head }: { base: string; head: string }) {
  const t = useTranslations("eval");
  const ops = React.useMemo(() => lineDiff(base, head), [base, head]);
  if (ops === null) {
    return (
      <>
        <p role="status" style={s.hint}>
          {t("compare.diffTooLarge")}
        </p>
        <div style={s.sideBySide}>
          <pre style={s.pre}>{base}</pre>
          <pre style={s.pre}>{head}</pre>
        </div>
      </>
    );
  }
  return (
    <pre style={s.pre} aria-label={t("compare.promptDiff")}>
      {ops.map((op, i) => (
        <span key={i} data-op={op.type} style={{ ...s.line, ...(op.type === "add" ? s.add : op.type === "del" ? s.del : null) }}>
          {op.type === "add" ? "+ " : op.type === "del" ? "- " : "  "}
          {op.text}
        </span>
      ))}
    </pre>
  );
}
