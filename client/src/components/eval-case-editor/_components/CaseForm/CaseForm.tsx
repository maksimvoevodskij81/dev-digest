/* CaseForm — the editor body + footer. All state is local; data goes through eval hooks.
   Everything from the case (diff, PR meta, names, notes) is rendered as plain text (AC-72). */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, Modal, Tabs, Toggle } from "@devdigest/ui";
import type {
  EvalCaseDetail,
  EvalCaseDraft,
  EvalCaseSaveInput,
  EvalCaseStatus,
  EvalCaseSource,
  EvalCaseLastResult,
  EvalExpectation,
} from "@devdigest/shared/contracts/eval-pipeline";
import { ApiError } from "../../../../lib/api";
import { evalErrorCode, useSaveEvalCase, useStartEvalRun, useUpdateEvalCase } from "../../../../lib/hooks/eval";
import {
  buildExpected,
  expectedJson,
  newExpectation,
  outsideDiffIndexes,
  parseDiffCoverage,
  parseWarning,
  type FormInit,
} from "../../helpers";
import { DIFF_ROWS } from "../../constants";
import { s } from "../../styles";
import { ExpectationsEditor } from "../ExpectationsEditor";

export interface CaseFormProps {
  owner: { kind: "agent" | "skill"; id: string; name?: string };
  caseId?: string;
  draft?: EvalCaseDraft;
  init: FormInit;
  status?: EvalCaseStatus;
  source?: EvalCaseSource;
  lastResult?: EvalCaseLastResult | null;
  /** undefined: plain text; null: source gone; string: link to the PR. */
  sourceHref?: string | null;
  hostAgentId?: string;
  onClose: () => void;
  onRegenerate?: () => unknown;
  onSaved?: (c: EvalCaseDetail) => void;
}

let seq = 0;
const nextId = () => `new-${++seq}`;

export function CaseForm(p: CaseFormProps) {
  const t = useTranslations("eval");
  const { owner, draft, init } = p;
  const save = useSaveEvalCase(owner.kind, owner.id);
  const update = useUpdateEvalCase();
  const start = useStartEvalRun(owner.kind, owner.id);

  const [name, setName] = React.useState(init.name);
  const [diff, setDiff] = React.useState(init.diff);
  const [prTitle, setPrTitle] = React.useState(init.prTitle);
  const [prBody, setPrBody] = React.useState(init.prBody);
  const [exps, setExps] = React.useState<EvalExpectation[]>(init.expectations);
  const [strict, setStrict] = React.useState(init.strict);
  const [notes, setNotes] = React.useState(init.notes);
  const [tab, setTab] = React.useState<"diff" | "prMeta">("diff");
  const [confirm, setConfirm] = React.useState(false);
  const [runOnSave, setRunOnSave] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [stale, setStale] = React.useState(false);
  const [savedId, setSavedId] = React.useState<string | undefined>();

  const caseId = p.caseId ?? savedId;
  const cov = React.useMemo(() => parseDiffCoverage(diff), [diff]);
  const files = React.useMemo(() => [...cov.keys()], [cov]);
  const outside = React.useMemo(() => outsideDiffIndexes(cov, exps), [cov, exps]);
  const expected = buildExpected(exps, strict);
  const json = React.useMemo(() => expectedJson(expected), [exps, strict]); // eslint-disable-line react-hooks/exhaustive-deps

  const warnings = (draft?.warnings ?? []).map(parseWarning).filter((w) => w.kind !== "noFiles" || cov.size === 0);
  const noFilesWarn = (draft?.warnings ?? []).some((w) => parseWarning(w).kind === "noFiles");
  const noFiles = noFilesWarn && cov.size === 0;
  const isDraftCase = p.status === "draft";
  const diffEdited = p.source?.kind === "finding" && (diff !== init.diff || p.source.edited);

  const canSave = name.trim() !== "" && outside.length === 0 && !noFiles && !stale && !busy;
  const canRun = !!caseId && p.status !== "draft" && !busy;

  const failure = (err: unknown) => {
    if (err instanceof ApiError && err.status === 409) {
      setStale(true);
      setError(null);
      return;
    }
    const code = evalErrorCode(err);
    if (code === "missing_api_key" || code === "no_active_cases" || code === "run_active") {
      setError(t(`dashboard.skipped.${code}`));
    } else {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const startRun = (id: string) =>
    start.mutateAsync({
      case_ids: [id],
      ...(p.hostAgentId ? { host_agent_id: p.hostAgentId } : {}),
    });

  const onSave = async () => {
    setBusy(true);
    setError(null);
    try {
      const input: EvalCaseSaveInput = {
        name: name.trim(),
        diff,
        pr_meta: { title: prTitle, body: prBody },
        expected,
        notes: notes.trim() ? notes : null,
        ...(confirm ? { confirm: true } : {}),
      };
      let saved: EvalCaseDetail;
      if (caseId) {
        saved = await update.mutateAsync({ id: caseId, input });
      } else {
        if (draft) {
          if (draft.source.finding_id) input.finding_id = draft.source.finding_id;
          if (draft.source.head_sha) input.preview_head_sha = draft.source.head_sha;
          if (draft.source.decision) input.preview_decision = draft.source.decision;
        }
        saved = await save.mutateAsync(input);
      }
      setSavedId(saved.id);
      p.onSaved?.(saved);
      if (runOnSave && saved.status === "active") await startRun(saved.id);
      p.onClose();
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const onRun = async () => {
    if (!caseId) return;
    setBusy(true);
    setError(null);
    try {
      await startRun(caseId);
      p.onClose();
    } catch (err) {
      failure(err);
    } finally {
      setBusy(false);
    }
  };

  const onRegenerate = async () => {
    try {
      await p.onRegenerate?.();
    } finally {
      setStale(false);
    }
  };

  const title = name.trim() ? t("caseEditor.caseTitle", { name: name.trim() }) : t("caseEditor.newCase");

  const sourceNode =
    p.source?.kind === "finding" ? (
      p.sourceHref === null ? (
        <span>{t("caseEditor.sourceGone")}</span>
      ) : p.sourceHref ? (
        <a href={p.sourceHref}>{t("caseEditor.sourceLink", { number: p.source.pr_number ?? 0 })}</a>
      ) : (
        <span>{t("caseEditor.sourceLink", { number: p.source.pr_number ?? 0 })}</span>
      )
    ) : null;

  return (
    <Modal
      width={1000}
      title={title}
      subtitle={owner.name}
      onClose={p.onClose}
      footer={
        <div style={s.footer}>
          <label style={{ ...s.row, fontSize: 13 }}>
            <Toggle on={runOnSave} onChange={setRunOnSave} />
            <span>{t("caseEditor.runOnSave")}</span>
          </label>
          <span style={s.spacer} />
          <Button onClick={p.onClose}>{t("caseEditor.cancel")}</Button>
          <Button icon="Play" disabled={!canRun} onClick={onRun}>
            {t("caseEditor.runCase")}
          </Button>
          <Button kind="primary" icon="Check" disabled={!canSave} loading={busy} onClick={onSave}>
            {busy ? t("caseEditor.saving") : t("caseEditor.save")}
          </Button>
        </div>
      }
    >
      <div style={s.body}>
        <div style={s.left}>
          {isDraftCase && <div style={s.banner("warn")}>{t("caseEditor.draftBanner")}</div>}
          {warnings.map((w, i) => (
            <div key={i} style={s.banner("warn")}>
              {w.kind === "reduced"
                ? t("caseEditor.diffReduced", { file: w.file })
                : w.kind === "noFiles"
                  ? t("caseEditor.noFiles")
                  : w.text}
            </div>
          ))}
          {stale && (
            <div role="alert" style={s.banner("err")}>
              <span>{t("caseEditor.stalePreview")}</span>{" "}
              <Button size="sm" onClick={onRegenerate}>{t("caseEditor.regenerate")}</Button>
            </div>
          )}
          {error && <div role="alert" style={s.banner("err")}>{error}</div>}

          <div>
            <label htmlFor="eval-case-name" style={s.label}>{t("caseEditor.nameLabel")} *</label>
            <input id="eval-case-name" autoFocus style={s.field} value={name} placeholder={t("caseEditor.namePlaceholder")}
              onChange={(e) => setName(e.target.value)} />
          </div>
          <div style={{ ...s.row, fontSize: 13, gap: 14 }}>
            {p.status && <span>{p.status === "draft" ? t("caseEditor.statusDraft") : t("caseEditor.statusActive")}</span>}
            {sourceNode && <span>{sourceNode}</span>}
          </div>
          {isDraftCase && (
            <label style={{ ...s.row, fontSize: 13 }}>
              <Toggle on={confirm} onChange={setConfirm} />
              <span>{t("caseEditor.confirmToggle")}</span>
            </label>
          )}

          <div>
            <span style={s.label}>{t("caseEditor.inputLabel")}</span>
            <Tabs
              pad="0"
              value={tab}
              onChange={(k) => setTab(k as "diff" | "prMeta")}
              tabs={[
                { key: "diff", label: t("caseEditor.tabs.diff") },
                { key: "prMeta", label: t("caseEditor.tabs.prMeta") },
              ]}
            />
            <div style={{ paddingTop: 10 }}>
              {tab === "diff" ? (
                <>
                  <textarea aria-label={t("caseEditor.tabs.diff")} rows={DIFF_ROWS} style={s.mono} value={diff}
                    placeholder={t("caseEditor.diffPlaceholder")} spellCheck={false}
                    onChange={(e) => setDiff(e.target.value)} />
                  {diffEdited && <div style={{ ...s.banner("warn"), marginTop: 8 }}>{t("caseEditor.editedDiff")}</div>}
                </>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <div>
                    <label htmlFor="eval-pr-title" style={s.label}>{t("caseEditor.titleLabel")}</label>
                    <input id="eval-pr-title" style={s.field} value={prTitle} placeholder={t("caseEditor.titlePlaceholder")}
                      onChange={(e) => setPrTitle(e.target.value)} />
                  </div>
                  <div>
                    <label htmlFor="eval-pr-body" style={s.label}>{t("caseEditor.bodyLabel")}</label>
                    <textarea id="eval-pr-body" rows={6} style={s.mono} value={prBody} placeholder={t("caseEditor.bodyPlaceholder")}
                      onChange={(e) => setPrBody(e.target.value)} />
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        <div style={s.right}>
          <ExpectationsEditor
            expectations={exps}
            files={files}
            outside={outside}
            onChange={setExps}
            onAdd={() => setExps([...exps, newExpectation(nextId(), files[0] ?? "")])}
          />
          <label style={{ ...s.row, fontSize: 13 }}>
            <Toggle on={strict} onChange={setStrict} />
            <span>{t("caseEditor.strict")}</span>
          </label>
          <div>
            <label htmlFor="eval-notes" style={s.label}>{t("caseEditor.notesLabel")}</label>
            <textarea id="eval-notes" rows={3} style={s.mono} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </div>
          <div>
            <div style={{ ...s.row, marginBottom: 6 }}>
              <span style={{ ...s.label, margin: 0 }}>{t("caseEditor.expectedOutput")}</span>
              <span role="status" style={{ fontSize: 12 }}>
                {json.valid ? t("caseEditor.validJson") : t("caseEditor.invalidJson")}
              </span>
            </div>
            <pre aria-label={t("caseEditor.expectedOutput")} style={s.pre}>{json.text}</pre>
          </div>
          {p.lastResult && (
            <div style={s.banner(p.lastResult.pass ? "ok" : "err")} aria-label={t("caseEditor.lastResult")} role="group">
              <strong>{p.lastResult.pass ? t("caseEditor.lastRunPassed") : t("caseEditor.lastRunFailed")}</strong>{" "}
              {t("evalsTab.resultLine", { expected: p.lastResult.expected_must_find, got: p.lastResult.got_findings })}
              {p.lastResult.error && <div>{p.lastResult.error}</div>}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
