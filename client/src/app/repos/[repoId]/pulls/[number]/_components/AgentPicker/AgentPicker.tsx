/* AgentPicker — choose agents for one PR and start a (multi-agent) review.
   Hands run ids up so the parent can stream SSE live status. */
"use client";

import React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { MULTI_AGENT_MAX_AGENTS } from "@devdigest/shared/contracts/multi-agent";
import { useAgents } from "../../../../../../../lib/hooks/agents";
import { useStartMultiReview, useLatestMultiRun } from "../../../../../../../lib/hooks/multi-agent";
import { ApiError } from "../../../../../../../lib/api";

export function AgentPicker({
  prId,
  warnMerged = false,
  onRunStart,
  onRunsStarted,
  onRunSettled,
}: {
  prId: string;
  /** PR is already merged/closed: warn, but still allow. */
  warnMerged?: boolean;
  onRunStart?: () => void;
  onRunsStarted?: (runIds: string[]) => void;
  onRunSettled?: () => void;
}) {
  const t = useTranslations("prReview");
  const { repoId } = useParams<{ repoId: string }>();
  const { data: agents } = useAgents();
  const start = useStartMultiReview();
  const latest = useLatestMultiRun(prId).data?.multi_run;
  const [open, setOpen] = React.useState(false);
  const [selected, setSelected] = React.useState<string[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const full = selected.length >= MULTI_AGENT_MAX_AGENTS;

  const toggle = (id: string) =>
    setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const run = async () => {
    setError(null);
    onRunStart?.();
    try {
      const res = await start.mutateAsync({ prId, agentIds: selected });
      onRunsStarted?.(res.runs.map((r) => r.run_id));
      setOpen(false);
    } catch (e) {
      setError(e instanceof ApiError && e.status === 429 ? t("picker.rateLimited") : (e as Error).message);
    } finally {
      onRunSettled?.();
    }
  };

  const configureHref = `/repos/${repoId}/multi-agent?pr=${prId}&agents=${selected.join(",")}&new=1`;

  return (
    <div style={{ position: "relative" }}>
      <Button kind="primary" size="sm" icon="Sparkles" iconRight="ChevronDown" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        {t("picker.trigger")}
      </Button>
      {open && (
        <div
          role="group"
          aria-label={t("picker.title")}
          style={{
            position: "absolute",
            right: 0,
            top: "100%",
            marginTop: 4,
            width: 300,
            zIndex: 20,
            padding: 12,
            display: "flex",
            flexDirection: "column",
            gap: 8,
            background: "var(--bg-elevated)",
            border: "1px solid var(--border)",
            borderRadius: 8,
          }}
        >
          {warnMerged && <div style={{ fontSize: 12, color: "var(--warn)" }}>{t("picker.mergedWarning")}</div>}
          {(agents ?? []).map((a) => (
            // Native input: the kit Checkbox has no `disabled` (needed for the max-5 limit).
            <label key={a.id} style={{ display: "flex", gap: 8, fontSize: 13, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={selected.includes(a.id)}
                disabled={full && !selected.includes(a.id)}
                onChange={() => toggle(a.id)}
              />
              <span>
                {a.name}{" "}
                <span style={{ color: "var(--text-muted)" }}>
                  {a.enabled ? a.model : `${a.model} · ${t("picker.disabled")}`}
                </span>
              </span>
            </label>
          ))}
          {agents?.length === 0 && (
            <Link href="/agents" style={{ fontSize: 12 }}>
              {t("picker.noAgents")}
            </Link>
          )}
          {full && <div style={{ fontSize: 12 }}>{t("picker.maxHint", { max: MULTI_AGENT_MAX_AGENTS })}</div>}
          {error && (
            <div role="alert" style={{ fontSize: 12, color: "var(--crit)" }}>
              {error}
            </div>
          )}
          <Button
            kind="primary"
            size="sm"
            disabled={selected.length === 0 || start.isPending}
            loading={start.isPending}
            onClick={run}
          >
            {t("picker.start", { count: selected.length })}
          </Button>
          <Link href={configureHref} style={{ fontSize: 12 }}>
            {t("picker.configure")}
          </Link>
          {latest && (
            <Link href={`/repos/${repoId}/multi-agent/${latest.id}`} style={{ fontSize: 12 }}>
              {t("picker.latest")}
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
