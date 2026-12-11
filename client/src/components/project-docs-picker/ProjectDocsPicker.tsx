"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import { TextInput } from "@devdigest/ui";
import {
  PROJECT_CONTEXT_BUDGET_TOKENS,
  PROJECT_DOC_LIST_CAP,
  type ProjectDoc,
} from "@devdigest/shared/contracts/project-context.js";
import { useActiveRepo } from "@/lib/repo-context";
import {
  useOwnerAttachments,
  useProjectDocs,
  useSaveOwnerAttachments,
  type ProjectContextOwnerKind,
} from "@/lib/hooks/project-context";
import { DocPreview } from "@/components/doc-preview";
import { buildSaveBody, filterDocs, isOverBudget, mergeRows, selectionTotals } from "./helpers";
import { s } from "./styles";

export interface ProjectDocsPickerProps {
  ownerKind: ProjectContextOwnerKind;
  ownerId: string;
}

/** Picks which project documents of the active repo an agent or skill uses. */
export function ProjectDocsPicker({ ownerKind, ownerId }: ProjectDocsPickerProps) {
  const t = useTranslations("context.picker");
  const { activeRepo } = useActiveRepo();
  if (!activeRepo) {
    return <EmptyState icon="Folder" title={t("noRepo.title")} body={t("noRepo.body")} />;
  }
  // Keyed by repo: a repo switch drops the draft, so a save always sends the repo it was loaded for.
  return (
    <PickerForRepo
      key={activeRepo.id}
      repoId={activeRepo.id}
      repoName={activeRepo.full_name}
      ownerKind={ownerKind}
      ownerId={ownerId}
    />
  );
}

function PickerForRepo({
  repoId,
  repoName,
  ownerKind,
  ownerId,
}: ProjectDocsPickerProps & { repoId: string; repoName: string }) {
  const t = useTranslations("context.picker");
  const docsQ = useProjectDocs(repoId);
  const viewQ = useOwnerAttachments(ownerKind, ownerId, repoId);
  const save = useSaveOwnerAttachments(ownerKind, ownerId);

  const [query, setQuery] = React.useState("");
  const [draft, setDraft] = React.useState<Set<string> | null>(null);
  const [detach, setDetach] = React.useState<Set<string>>(new Set());
  const [previewPath, setPreviewPath] = React.useState<string | null>(null);

  const header = <div style={s.repo}>{t("repoLabel", { repo: repoName })}</div>;

  if (docsQ.isError || viewQ.isError) {
    return (
      <div style={s.root}>
        {header}
        <ErrorState
          title={t("loadError")}
          onRetry={() => {
            void docsQ.refetch();
            void viewQ.refetch();
          }}
        />
      </div>
    );
  }
  if (!docsQ.data || !viewQ.data) {
    return (
      <div style={s.root} role="status" aria-label={t("loadError")}>
        {header}
        <Skeleton />
      </div>
    );
  }

  const list = docsQ.data;
  if (list.status === "not_cloned") {
    return (
      <div style={s.root}>
        {header}
        <EmptyState icon="Folder" title={t("notCloned.title")} body={t("notCloned.body")} />
      </div>
    );
  }

  const docs: readonly ProjectDoc[] = list.docs;
  const view = viewQ.data;
  const listedPaths = new Set(docs.map((d) => d.path));
  const checked = draft ?? new Set(view.paths.filter((p) => listedPaths.has(p)));
  const rows = mergeRows(docs, view);
  const visible = filterDocs(rows, query);
  const totals = selectionTotals(docs, checked);

  const toggle = (path: string, on: boolean) => {
    const next = new Set(checked);
    if (on) next.add(path);
    else next.delete(path);
    setDraft(next);
  };
  const toggleDetach = (path: string) => {
    const next = new Set(detach);
    if (next.has(path)) next.delete(path);
    else next.add(path);
    setDetach(next);
  };
  const onSave = () => {
    save.mutate(buildSaveBody(repoId, docs, checked, detach), {
      onSuccess: () => {
        setDraft(null);
        setDetach(new Set());
      },
    });
  };

  return (
    <div style={s.root}>
      {header}
      <TextInput
        value={query}
        onChange={setQuery}
        placeholder={t("searchPlaceholder")}
        aria-label={t("searchLabel")}
      />
      {list.truncated && <div style={s.note}>{t("truncated", { cap: PROJECT_DOC_LIST_CAP })}</div>}
      {visible.length === 0 ? (
        <EmptyState icon="Folder" title={t("noMatch.title")} body={t("noMatch.body", { roots: list.roots.join(", ") })} />
      ) : (
        <ul style={s.list}>
          {visible.map((row) => (
            <li key={row.path} style={s.row}>
              {row.notInRepo ? (
                <>
                  <span className="mono" style={s.path}>
                    {row.path}
                  </span>
                  <Badge>{t("notInRepo")}</Badge>
                  {detach.has(row.path) && <span style={s.meta}>{t("detachPending")}</span>}
                  <Button size="sm" kind="ghost" aria-pressed={detach.has(row.path)} onClick={() => toggleDetach(row.path)}>
                    {t("detach", { path: row.path })}
                  </Button>
                </>
              ) : (
                row.doc && (
                  <>
                    <input
                      type="checkbox"
                      checked={checked.has(row.path)}
                      disabled={row.tooLarge && !row.attached}
                      aria-label={t("checkboxLabel", { path: row.path })}
                      onChange={(e) => toggle(row.path, e.target.checked)}
                    />
                    <span className="mono" style={s.path}>
                      {row.path}
                    </span>
                    <Badge>{t(`type.${row.doc.type}`)}</Badge>
                    <span style={s.meta}>
                      {row.doc.tokens_estimated
                        ? t("tokensEstimate", { tokens: row.doc.tokens })
                        : t("tokens", { tokens: row.doc.tokens })}
                    </span>
                    {row.tooLarge && !row.attached && <span style={s.warn}>{t("tooLarge")}</span>}
                    <Button size="sm" kind="ghost" onClick={() => setPreviewPath(row.path)}>
                      {t("preview", { path: row.path })}
                    </Button>
                  </>
                )
              )}
            </li>
          ))}
        </ul>
      )}
      {previewPath && (
        <div>
          <Button size="sm" kind="ghost" onClick={() => setPreviewPath(null)}>
            {t("closePreview")}
          </Button>
          <DocPreview repoId={repoId} path={previewPath} />
        </div>
      )}
      <div style={s.footer}>
        <div>
          <div>
            {t("summary", { count: totals.count, tokens: totals.tokens })}
            {totals.hasEstimate && <span style={s.meta}> ({t("includesEstimates")})</span>}
          </div>
          {isOverBudget(totals.tokens) && (
            <div role="alert" style={s.warn}>
              {t("overBudget", { budget: PROJECT_CONTEXT_BUDGET_TOKENS })}
            </div>
          )}
          {save.isError && (
            <div role="alert" style={s.warn}>
              {t("saveError")}
            </div>
          )}
        </div>
        <Button kind="primary" onClick={onSave} loading={save.isPending}>
          {save.isPending ? t("saving") : t("save")}
        </Button>
      </div>
    </div>
  );
}
