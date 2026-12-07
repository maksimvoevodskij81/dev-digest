/* VersioningTab — version history (newest first). The current version gets a
   badge; older ones can be diffed against it or restored (as a new version). */
"use client";

import React from "react";
import { useFormatter, useTranslations } from "next-intl";
import { Badge, Button, EmptyState, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import type { SkillVersion } from "@devdigest/shared/contracts/skills";
import { useRestoreSkill, useSkillVersions } from "../../../../../../../lib/hooks/skills";
import { useToast } from "../../../../../../../lib/toast";
import { ConfirmDeleteModal } from "../../../../../../../components/confirm-modal";
import { DiffModal } from "./_components/DiffModal";
import { s } from "./styles";

export function VersioningTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const format = useFormatter();
  const toast = useToast();
  const { data: versions, isLoading, isError, refetch } = useSkillVersions(skill.id);
  const restore = useRestoreSkill();
  const [diffOf, setDiffOf] = React.useState<SkillVersion | null>(null);
  const [restoreOf, setRestoreOf] = React.useState<SkillVersion | null>(null);

  // The current body is the skill's own body; versions may lag a refetch behind.
  const current = versions?.find((v) => v.current);
  const currentVersion = current?.version ?? skill.version;
  const currentBody = current?.body ?? skill.body;
  const next = skill.version + 1;

  const confirmRestore = (v: SkillVersion) =>
    restore.mutate(
      { id: skill.id, version: v.version },
      {
        onSuccess: (saved) => {
          toast.success(t("versions.restored", { version: v.version, next: saved.version }));
          setRestoreOf(null);
        },
      },
    );

  if (isLoading) return <Skeleton height={120} />;
  if (isError) return <ErrorState body={t("versions.loadError")} onRetry={() => refetch()} />;
  if (!versions || versions.length === 0) return <EmptyState icon="History" title={t("versions.empty")} />;

  return (
    <div style={s.wrap}>
      <h2 style={s.h2}>{t("versions.title")}</h2>
      <p style={s.hint}>{t("versions.hint")}</p>
      <ul style={s.list}>
        {versions.map((v) => (
          <li key={v.version} style={s.row(v.current)} data-testid={`version-row-${v.version}`}>
            <span className="mono" style={s.version}>
              {t("versions.version", { version: v.version })}
            </span>
            <span style={s.date}>
              {format.dateTime(new Date(v.created_at), { dateStyle: "medium", timeStyle: "short" })}
            </span>
            {v.current ? (
              <Badge color="var(--accent)" bg="var(--accent-bg)" style={s.right}>
                {t("versions.current")}
              </Badge>
            ) : (
              <span style={s.actions}>
                <Button kind="ghost" size="sm" icon="Eye" onClick={() => setDiffOf(v)}>
                  {t("versions.diff")}
                </Button>
                <Button kind="secondary" size="sm" icon="History" onClick={() => setRestoreOf(v)}>
                  {t("versions.restore")}
                </Button>
              </span>
            )}
          </li>
        ))}
      </ul>

      {diffOf && (
        <DiffModal
          fromVersion={diffOf.version}
          fromBody={diffOf.body}
          toVersion={currentVersion}
          toBody={currentBody}
          onClose={() => setDiffOf(null)}
        />
      )}
      {restoreOf && (
        <ConfirmDeleteModal
          tone="primary"
          title={t("versions.restoreTitle", { version: restoreOf.version })}
          body={t("versions.restoreBody", { version: restoreOf.version, next })}
          confirmLabel={t("versions.restoreConfirm")}
          pendingLabel={t("versions.restoring")}
          cancelLabel={t("versions.cancel")}
          pending={restore.isPending}
          onConfirm={() => confirmRestore(restoreOf)}
          onCancel={() => setRestoreOf(null)}
        />
      )}
    </div>
  );
}
