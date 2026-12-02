/* SkillsTab — every workspace skill as a row. Toggle = link/unlink (saved
   immediately). Linked rows come first in link order (= prompt order) and can
   be reordered by native drag & drop or Alt+↑/↓. Every change sends the whole
   ordered set; the hook updates the cache optimistically and rolls back on error. */
"use client";

import React from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Badge, EmptyState, ErrorState, Icon, Skeleton } from "@devdigest/ui";
import { useAgentSkillLinks, useSetAgentSkills, useSkills } from "../../../../../../../lib/hooks/skills";
import { SkillRow } from "./_components/SkillRow";
import { buildRows, filterRows, linkedIdsFrom, moveBy, moveTo, toggleLink } from "./helpers";
import { s } from "./styles";

export function SkillsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const router = useRouter();
  const skillsQ = useSkills();
  const linksQ = useAgentSkillLinks(agentId);
  const setSkills = useSetAgentSkills(agentId);
  const [query, setQuery] = React.useState("");
  const [dragId, setDragId] = React.useState<string | null>(null);
  const [overId, setOverId] = React.useState<string | null>(null);
  const [announce, setAnnounce] = React.useState("");
  const rowEls = React.useRef(new Map<string, HTMLDivElement>());
  const refocusId = React.useRef<string | null>(null);

  const skills = skillsQ.data ?? [];
  const linkedIds = linkedIdsFrom(linksQ.data ?? [], skills);
  const rows = filterRows(buildRows(skills, linkedIds), query);
  const orderKey = linkedIds.join(",");

  // Moving a focused node in the DOM can drop focus; put it back on the moved row.
  React.useEffect(() => {
    const id = refocusId.current;
    if (!id) return;
    refocusId.current = null;
    rowEls.current.get(id)?.focus();
  }, [orderKey]);

  const save = (skill_ids: string[]) => {
    if (skill_ids.join(",") !== orderKey) setSkills.mutate({ skill_ids });
  };

  const onKeyDown = (id: string, name: string) => (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
    e.preventDefault();
    const next = moveBy(linkedIds, id, e.key === "ArrowUp" ? -1 : 1);
    if (next === linkedIds) return;
    refocusId.current = id;
    setAnnounce(t("skills.moved", { name, position: next.indexOf(id) + 1 }));
    save(next);
  };

  const dnd = (id: string, name: string) => ({
    onDragStart: (e: React.DragEvent<HTMLDivElement>) => {
      setDragId(id);
      e.dataTransfer?.setData("text/plain", id);
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    },
    onDragOver: (e: React.DragEvent<HTMLDivElement>) => {
      if (!dragId) return;
      e.preventDefault(); // allow drop on linked rows only
      if (overId !== id) setOverId(id);
    },
    onDrop: (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (dragId) save(moveTo(linkedIds, dragId, id));
      setDragId(null);
      setOverId(null);
    },
    onDragEnd: () => {
      setDragId(null);
      setOverId(null);
    },
    onKeyDown: onKeyDown(id, name),
  });

  if (skillsQ.isLoading || linksQ.isLoading) {
    return (
      <div style={s.wrap}>
        <Skeleton height={24} width={200} />
        <Skeleton height={160} style={{ marginTop: 16 }} />
      </div>
    );
  }
  if (skillsQ.isError || linksQ.isError) {
    return (
      <ErrorState
        body={t("skills.loadError")}
        onRetry={() => {
          void skillsQ.refetch();
          void linksQ.refetch();
        }}
      />
    );
  }
  if (skills.length === 0) {
    return (
      <EmptyState
        icon="Sparkles"
        title={t("skills.emptyTitle")}
        body={t("skills.emptyBody")}
        cta={t("skills.emptyCta")}
        onCta={() => router.push("/skills")}
      />
    );
  }

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t("skills.title")}</h2>
        <Badge color="var(--accent)" bg="var(--accent-bg)">
          {t("skills.enabledCount", { linked: linkedIds.length, total: skills.length })}
        </Badge>
        <div style={s.search}>
          <Icon.Search size={13} style={s.searchIcon} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("skills.filterPlaceholder")}
            aria-label={t("skills.filterLabel")}
            style={s.searchInput}
          />
        </div>
      </div>
      <p style={s.hint}>{t("skills.orderHint")}</p>
      <p style={s.subHint}>{t("skills.keyboardHint")}</p>
      <div style={s.list} role="list">
        {rows.length === 0 && <div style={s.noMatch}>{t("skills.noMatch", { q: query })}</div>}
        {rows.map((row) => {
          const { id, name } = row.skill;
          return (
            <div role="listitem" key={id}>
              <SkillRow
                row={row}
                linkedCount={linkedIds.length}
                dragging={dragId === id}
                dropTarget={overId === id && dragId !== id}
                onToggle={(on) => save(toggleLink(linkedIds, id, on))}
                reorder={row.linked ? dnd(id, name) : undefined}
                rowRef={(el) => {
                  if (el) rowEls.current.set(id, el);
                  else rowEls.current.delete(id);
                }}
              />
            </div>
          );
        })}
      </div>
      <div aria-live="polite" style={s.srOnly}>
        {announce}
      </div>
    </div>
  );
}
