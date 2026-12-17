"use client";

import { useTranslations } from "next-intl";
import { SelectInput } from "@devdigest/ui";
import { CiFailOn, type Agent } from "@devdigest/shared";
import { useUpdateAgent } from "@/lib/hooks/agents";

/** "Fail CI on" selector: saves `ci_fail_on` on change (AC-28a). */
export function FailOnSelect({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const ta = useTranslations("agents");
  const update = useUpdateAgent();
  const options = CiFailOn.options.map((v) => ({ value: v, label: ta(`config.ciFailOnOptions.${v}`) }));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, maxWidth: 360 }}>
      <label style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13 }}>
        <span style={{ fontWeight: 500 }}>{t("failOnLabel")}</span>
        <SelectInput
          mono={false}
          value={agent.ci_fail_on}
          onChange={(v) => update.mutate({ id: agent.id, patch: { ci_fail_on: v as CiFailOn } })}
          options={options}
        />
      </label>
      {update.isPending && <span role="status" style={{ fontSize: 12, color: "var(--text-secondary)" }}>{t("failOnSaving")}</span>}
      {update.isError && <span role="alert" style={{ fontSize: 12, color: "var(--danger, #c00)" }}>{t("failOnError")}</span>}
    </div>
  );
}
