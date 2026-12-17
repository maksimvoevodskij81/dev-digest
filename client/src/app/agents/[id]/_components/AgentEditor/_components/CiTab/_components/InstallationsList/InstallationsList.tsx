"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { CiInstallationDetail } from "@devdigest/shared/contracts/ci-export";
import { safeHttpsUrl } from "@/components/ci-runs-table";

const th = { textAlign: "left", padding: "8px 12px", fontWeight: 500 } as const;
const td = { padding: "8px 12px", verticalAlign: "top" } as const;

export function InstallationsList({
  installations,
  onUpdate,
}: {
  installations: readonly CiInstallationDetail[];
  onUpdate: (i: CiInstallationDetail) => void;
}) {
  const t = useTranslations("ci.ciTab");
  const cols = ["repo", "target", "installedAt", "workflowVersion", "pr"] as const;
  return (
    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
      <thead>
        <tr>
          {cols.map((c) => (
            <th key={c} scope="col" style={th}>
              {t(`columns.${c}`)}
            </th>
          ))}
          <th style={th} />
        </tr>
      </thead>
      <tbody>
        {installations.map((i) => {
          const pr = safeHttpsUrl(i.pr_url);
          return (
            <tr key={i.id} style={{ borderTop: "1px solid var(--border)" }}>
              <td style={td}>
                {i.repo}
                {/* check_name is empty on old rows: omit the line instead of showing a blank name */}
                {i.check_name && <div style={{ color: "var(--text-secondary)" }}>{t("requiredCheck", { check: i.check_name })}</div>}
              </td>
              <td style={td}>{i.target_type}</td>
              <td style={td}>{new Date(i.installed_at).toLocaleDateString()}</td>
              <td style={td}>{t("workflowVersion", { version: i.workflow_version })}</td>
              <td style={td}>
                {pr ? (
                  <a href={pr} target="_blank" rel="noopener noreferrer">
                    {t("viewPr")}
                  </a>
                ) : (
                  t("noPr")
                )}
              </td>
              <td style={td}>
                {i.out_of_date && (
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                    <span style={{ color: "var(--warn, #b60)" }}>{t("outOfDate")}</span>
                    <Button kind="secondary" size="sm" onClick={() => onUpdate(i)}>
                      {t("updateAction")}
                    </Button>
                  </span>
                )}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
