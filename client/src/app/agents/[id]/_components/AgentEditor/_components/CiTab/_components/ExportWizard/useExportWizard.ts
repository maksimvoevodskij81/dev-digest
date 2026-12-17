"use client";

import { useEffect, useRef, useState } from "react";
import type { CiExportPreview, CiExportResult, CiInstallationDetail, CiPostAs, CiTrigger } from "@devdigest/shared/contracts/ci-export";
import { useCiExport, useCiPreview } from "@/lib/hooks/ci";
import { useRepos } from "@/lib/hooks/core";
import { DEFAULT_TRIGGERS } from "./constants";
import { downloadZip } from "./helpers";

export type PreviewStatus = "idle" | "loading" | "error" | "ready";
type Choice = { repo: string; triggers: CiTrigger[]; postAs: CiPostAs };
export type InstallAction = "open_pr" | "files";

export interface WizardOptions {
  initialStep?: number;
  /** "Update": start from an existing installation, so its repo, triggers and post mode are kept. */
  installation?: Pick<CiInstallationDetail, "repo" | "triggers" | "post_as">;
}

export function useExportWizard(agentId: string, { initialStep = 0, installation }: WizardOptions = {}) {
  const repos = useRepos();
  const previewM = useCiPreview(agentId);
  const exportM = useCiExport(agentId);

  const [step, setStep] = useState(initialStep);
  const [repoSel, setRepoSel] = useState(installation?.repo ?? "");
  const [triggers, setTriggers] = useState<CiTrigger[]>(installation?.triggers ?? DEFAULT_TRIGGERS);
  const [postAs, setPostAs] = useState<CiPostAs>(installation?.post_as ?? "github_review");
  const [status, setStatus] = useState<PreviewStatus>("idle");
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [meta, setMeta] = useState<CiExportPreview | null>(null);
  const [workflowText, setWorkflowText] = useState("");
  const [edited, setEdited] = useState(false);
  const [pendingChange, setPendingChange] = useState<Choice | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [result, setResult] = useState<{ action: InstallAction; data: CiExportResult } | null>(null);
  const [pendingAction, setPendingAction] = useState<InstallAction | null>(null);
  // Bumped on every invalidation: a late preview response with an older id is dropped.
  const seq = useRef(0);
  const inFlight = useRef(false);

  const repo = repoSel || repos.data?.[0]?.full_name || "";
  const base = repos.data?.find((r) => r.full_name === repo)?.default_branch ?? "main";

  async function generate(c: Choice) {
    const id = ++seq.current;
    setStatus("loading");
    setPreviewError(null);
    try {
      const r = await previewM.mutateAsync({ repo: c.repo, target: "gha", action: "files", triggers: c.triggers, post_as: c.postAs, base });
      if (id !== seq.current) return;
      setMeta(r);
      setWorkflowText(r.files.find((f) => f.path === r.workflow_path)?.contents ?? "");
      setStatus("ready");
    } catch (e) {
      if (id !== seq.current) return;
      setStatus("error");
      setPreviewError(e instanceof Error ? e.message : String(e)); // names the invalid field (AC-20)
    }
  }

  function apply(c: Choice) {
    seq.current++; // the old preview (and any response still in flight) is stale now
    setRepoSel(c.repo);
    setTriggers(c.triggers);
    setPostAs(c.postAs);
    setMeta(null);
    setWorkflowText("");
    setEdited(false);
    setStatus("idle");
    if (step >= 2) void generate(c);
  }

  /** Repo / trigger / post mode change. Asks first when the user edited the workflow (AC-11). */
  function change(patch: Partial<Choice>) {
    const next = { repo, triggers, postAs, ...patch };
    if (edited) setPendingChange(next);
    else apply(next);
  }

  // Update flow: opened on Preview or later, so the files are generated on mount.
  useEffect(() => {
    if (initialStep >= 1 && repo) void generate({ repo, triggers, postAs });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function next() {
    if (step === 0 && (status === "idle" || status === "error")) void generate({ repo, triggers, postAs });
    setStep((x) => Math.min(3, x + 1));
  }

  async function install(action: InstallAction) {
    if (inFlight.current) return;
    inFlight.current = true;
    setPendingAction(action);
    setInstallError(null);
    try {
      const data = await exportM.mutateAsync({
        repo, target: "gha", action, triggers, post_as: postAs, base,
        ...(edited ? { workflow_text: workflowText } : {}), // only a hand-edited workflow overrides the server's
      });
      setResult({ action, data });
      if (action === "files" && data.zip_base64) downloadZip(data.zip_base64, "devdigest-ci.zip");
    } catch (e) {
      setInstallError(e instanceof Error ? e.message : String(e));
    } finally {
      inFlight.current = false;
      setPendingAction(null);
    }
  }

  return {
    repos: repos.data ?? [], repo, base, step, triggers, postAs, status, previewError, meta, edited, workflowText,
    files: status === "ready" && meta ? meta.files : [],
    pendingChange, installError, result, pendingAction, installing: pendingAction !== null,
    setRepo: (r: string) => change({ repo: r }),
    setTriggers: (t: CiTrigger[]) => change({ triggers: t }),
    setPostAs: (p: CiPostAs) => change({ postAs: p }),
    editWorkflow: (text: string) => {
      setWorkflowText(text);
      setEdited(true);
    },
    confirmChange: () => {
      if (pendingChange) apply(pendingChange);
      setPendingChange(null);
    },
    cancelChange: () => setPendingChange(null),
    next,
    back: () => setStep((x) => Math.max(0, x - 1)),
    install,
  };
}

export type Wizard = ReturnType<typeof useExportWizard>;
