"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton, Tabs } from "@devdigest/ui";
import { PROJECT_DOC_MAX_BYTES, type ProjectDoc } from "@devdigest/shared/contracts/project-context.js";
import { DocPreview } from "@/components/doc-preview";
import { useAgents } from "@/lib/hooks/agents";
import { useDocAttachedTo, useToggleDocAttachment } from "@/lib/hooks/project-context";
import { useSkills } from "@/lib/hooks/skills";
import { s } from "./styles";

type TabKey = "agent" | "skill";

/** Preview of one document plus per-agent / per-skill attach checkboxes. No edit controls. */
export function AttachedToPanel({
  repoId,
  doc,
  onClose,
}: {
  repoId: string;
  doc: ProjectDoc;
  onClose: () => void;
}) {
  const t = useTranslations("context");
  const [tab, setTab] = React.useState<TabKey>("agent");
  const agentsQ = useAgents();
  const skillsQ = useSkills();
  const attachedQ = useDocAttachedTo(repoId, doc.path);
  const toggle = useToggleDocAttachment(repoId);

  const tooLarge = doc.size_bytes > PROJECT_DOC_MAX_BYTES;
  const owners =
    tab === "agent"
      ? (agentsQ.data ?? []).map((a) => ({ id: a.id, name: a.name }))
      : (skillsQ.data ?? []).map((k) => ({ id: k.id, name: k.name }));
  const attached = new Set(((tab === "agent" ? attachedQ.data?.agents : attachedQ.data?.skills) ?? []).map((o) => o.id));
  const ownersLoading = tab === "agent" ? agentsQ.isLoading : skillsQ.isLoading;

  return (
    <section style={s.root} aria-label={t("page.attachedTo.region", { path: doc.path })}>
      <div style={s.head}>
        <h2 style={s.heading}>{t("page.attachedTo.title")}</h2>
        <Button size="sm" kind="ghost" onClick={onClose}>
          {t("picker.closePreview")}
        </Button>
      </div>
      <DocPreview repoId={repoId} path={doc.path} />
      <Tabs
        pad="0"
        value={tab}
        onChange={(k) => setTab(k as TabKey)}
        tabs={[
          { key: "agent", label: t("page.attachedTo.agents") },
          { key: "skill", label: t("page.attachedTo.skills") },
        ]}
      />
      {attachedQ.isError && <ErrorState title={t("page.attachedTo.loadError")} onRetry={() => void attachedQ.refetch()} />}
      {toggle.isError && (
        <div role="alert" style={s.warn}>
          {t("page.attachedTo.toggleError")}
        </div>
      )}
      {tooLarge && <div style={s.warn}>{t("picker.tooLarge")}</div>}
      {ownersLoading || attachedQ.isLoading ? (
        <Skeleton height={60} />
      ) : owners.length === 0 ? (
        <div style={s.note}>{tab === "agent" ? t("page.attachedTo.noAgents") : t("page.attachedTo.noSkills")}</div>
      ) : (
        <ul style={s.list}>
          {owners.map((o) => {
            const on = attached.has(o.id);
            return (
              <li key={o.id} style={s.item}>
                <label style={s.item}>
                  <input
                    type="checkbox"
                    checked={on}
                    disabled={(tooLarge && !on) || toggle.isPending}
                    aria-label={t("page.attachedTo.toggle", { name: o.name })}
                    onChange={(e) =>
                      toggle.mutate({ path: doc.path, owner_kind: tab, owner_id: o.id, attached: e.target.checked })
                    }
                  />
                  {o.name}
                </label>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
