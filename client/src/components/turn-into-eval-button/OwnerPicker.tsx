/* OwnerPicker - asks who owns the eval case when the finding is external (it has no agent).
   One labelled select with two groups (agents, skills). Choosing an item calls onPick. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useAgents } from "../../lib/hooks/agents";
import { useSkills } from "../../lib/hooks/skills";
import type { EvalDraftOwner } from "../../lib/hooks/eval";
import { parseOwnerValue, ownerValue } from "./helpers";

export function OwnerPicker({ findingId, onPick }: { findingId: string; onPick: (o: EvalDraftOwner) => void }) {
  const t = useTranslations("externalFindings.owner");
  const agents = useAgents().data ?? [];
  const skills = useSkills().data ?? [];
  const selectId = `eval-owner-${findingId}`;

  return (
    <div style={{ marginTop: 6, fontSize: 12 }}>
      <label htmlFor={selectId} style={{ display: "block", marginBottom: 2 }}>
        {t("label")}
      </label>
      <select
        id={selectId}
        value=""
        onChange={(e) => {
          const owner = parseOwnerValue(e.target.value);
          if (owner) onPick(owner);
        }}
      >
        <option value="">{t("pick")}</option>
        <optgroup label={t("agent")}>
          {agents.map((a) => (
            <option key={a.id} value={ownerValue("agent", a.id)}>
              {a.name}
            </option>
          ))}
        </optgroup>
        <optgroup label={t("skill")}>
          {skills.map((sk) => (
            <option key={sk.id} value={ownerValue("skill", sk.id)}>
              {sk.name}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}
