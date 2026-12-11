/* EvalCasesPanel - shared Evals tab body for agents and skills (designs 05, 07): metric cards +
   regression alert, case list with Run / Edit / Delete / Confirm, Run all, New case, run history,
   run detail and compare. `hostAgentId` is sent on EVERY start (row Run, Run all, Case Editor). */
"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { EvalRunCreateInput } from "@devdigest/shared/contracts/eval-pipeline";
import { ConfirmDeleteModal } from "@/components/confirm-modal";
import { EvalCallout } from "@/components/eval-callout";
import { EvalRunDialog } from "@/components/eval-run-dialog";
import { latestFinishedPaired } from "@/lib/eval-selectors";
import {
  evalErrorCode,
  useActiveEvalRuns,
  useConfirmEvalCase,
  useDeleteEvalCase,
  useEvalCases,
  useEvalOverview,
  useEvalRun,
  useStartEvalRun,
} from "@/lib/hooks";
import { EvalCaseEditor } from "../eval-case-editor";
import { EvalCompareModal } from "../eval-compare";
import { EvalMetricCards, RegressionAlert } from "../eval-metrics";
import { EvalRunDetail } from "../eval-run-detail";
import { EvalRunHistory } from "../eval-run-history";
import { CaseRow } from "./_components/CaseRow";
import { summarize } from "./helpers";
import { s } from "./styles";

export interface EvalCasesPanelProps {
  owner: { kind: "agent" | "skill"; id: string; name?: string };
  /** Skill owners: the agent that hosts the skill. Sent on every run start. */
  hostAgentId?: string;
  /** Disable every start (e.g. a skill with no host agent). */
  startDisabled?: boolean;
}

type Editor = { caseId?: string } | null;
const KNOWN_CODES = ["missing_api_key", "no_active_cases", "run_active"] as const;

export function EvalCasesPanel({ owner, hostAgentId, startDisabled = false }: EvalCasesPanelProps) {
  const t = useTranslations("eval");
  const cases = useEvalCases(owner.kind, owner.id);
  const overview = useEvalOverview(owner.kind, owner.id);
  const active = useActiveEvalRuns();
  const start = useStartEvalRun(owner.kind, owner.id);
  const confirm = useConfirmEvalCase();
  const del = useDeleteEvalCase();

  const [editor, setEditor] = useState<Editor>(null);
  const [toDelete, setToDelete] = useState<{ id: string; name: string } | null>(null);
  const [openRun, setOpenRun] = useState<string | null>(null);
  const [pair, setPair] = useState<{ base: string; head: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [runDialog, setRunDialog] = useState(false);

  const list = cases.data ?? [];
  const activeRun = (active.data ?? []).find((r) => r.owner_kind === owner.kind && r.owner_id === owner.id);
  const blocked = startDisabled || !!activeRun || start.isPending;
  const { passed, total } = summarize(list);
  const ov = overview.data;
  // P-42: skill rows show the effect from the newest finished paired run of ANY scope.
  const pairedId = owner.kind === "skill" && ov ? latestFinishedPaired(ov.history)?.id : undefined;
  const pairedRun = useEvalRun(pairedId);
  const effectByCase = new Map((pairedRun.data?.case_effects ?? []).map((e) => [e.case_id, e.effect]));

  const begin = async (input: EvalRunCreateInput) => {
    setError(null);
    try {
      await start.mutateAsync({ ...input, ...(hostAgentId ? { host_agent_id: hostAgentId } : {}) });
    } catch (err) {
      const code = evalErrorCode(err);
      const known = KNOWN_CODES.find((c) => c === code);
      setError(known ? t(`dashboard.skipped.${known}`) : err instanceof Error ? err.message : String(err));
    }
  };

  const doDelete = () => {
    if (!toDelete) return;
    del.mutate(toDelete.id, { onSuccess: () => setToDelete(null) });
  };

  return (
    <div style={s.root}>
      {ov && (
        <section style={s.section}>
          <RegressionAlert alerts={ov.alerts} />
          {owner.kind === "agent" && (
            <EvalCallout callout={ov.callout} onOpenCompare={(base, head) => setPair({ base, head })} />
          )}
          <EvalMetricCards run={ov.latest_full} deltas={ov.deltas} />
        </section>
      )}

      <section style={s.section}>
        <div style={s.bar}>
          <div style={s.heading}>
            <h3 style={s.title}>{t("evalsTab.casesHeading")}</h3>
            {total > 0 && <span style={s.summary}>{t("evalsTab.summaryPassing", { passed, total })}</span>}
          </div>
          <div style={s.actions}>
            <Button
              kind="secondary"
              icon="Play"
              disabled={blocked || list.length === 0}
              onClick={() => setRunDialog(true)}
            >
              {activeRun ? t("evalsTab.running") : t("evalsTab.runAll")}
            </Button>
            <Button kind="primary" icon="Plus" onClick={() => setEditor({})}>
              {t("evalsTab.newCase")}
            </Button>
          </div>
        </div>

        {error && (
          <div role="alert" style={s.error}>
            {error}
          </div>
        )}

        {cases.isLoading ? (
          <div role="status">{t("evalsTab.loadingCases")}</div>
        ) : list.length === 0 ? (
          <div style={s.empty}>{t("evalsTab.emptyState")}</div>
        ) : (
          <ul style={s.list}>
            {list.map((c) => (
              <CaseRow
                key={c.id}
                item={c}
                runDisabled={blocked}
                effect={effectByCase.get(c.id) ?? null}
                running={!!activeRun && (start.variables?.case_ids ?? []).includes(c.id)}
                confirming={confirm.isPending}
                onRun={() => begin({ case_ids: [c.id] })}
                onEdit={() => setEditor({ caseId: c.id })}
                onDelete={() => setToDelete({ id: c.id, name: c.name })}
                onConfirm={() => confirm.mutate(c.id)}
              />
            ))}
          </ul>
        )}
      </section>

      {ov && ov.history.length > 0 && (
        <section style={s.section}>
          <EvalRunHistory
            runs={ov.history}
            onOpen={setOpenRun}
            onCompare={(base, head) => setPair({ base, head })}
          />
        </section>
      )}

      {editor && (
        <EvalCaseEditor
          owner={owner}
          caseId={editor.caseId}
          hostAgentId={hostAgentId}
          onClose={() => setEditor(null)}
        />
      )}
      {toDelete && (
        <ConfirmDeleteModal
          title={toDelete.name}
          body={t("evalsTab.deleteConfirm")}
          confirmLabel={t("evalsTab.delete")}
          cancelLabel={t("caseEditor.cancel")}
          pending={del.isPending}
          onConfirm={doDelete}
          onCancel={() => setToDelete(null)}
        />
      )}
      {runDialog && (
        <EvalRunDialog
          owner={owner}
          hostAgentId={hostAgentId}
          onStarted={() => setRunDialog(false)}
          onClose={() => setRunDialog(false)}
        />
      )}
      {openRun && <EvalRunDetail runId={openRun} onClose={() => setOpenRun(null)} />}
      {pair && <EvalCompareModal baseRunId={pair.base} headRunId={pair.head} onClose={() => setPair(null)} />}
    </div>
  );
}
