"use client";

import { useTranslations } from "next-intl";
import type { MasonTicket } from "@devdigest/shared/contracts/mason";
import { s } from "../../styles";

export function ChildrenTable({ children }: { children: MasonTicket["children"] }) {
  const t = useTranslations("masonTicket.children");
  return (
    <section aria-labelledby="mt-children">
      <h2 id="mt-children" style={s.h2}>{t("title")}</h2>
      {children.length === 0 ? (
        <p style={s.muted}>{t("empty")}</p>
      ) : (
        <table style={s.table}>
          <thead>
            <tr>
              {(["id", "repo", "childTitle", "status", "pr", "dependsOn"] as const).map((k) => (
                <th key={k} scope="col" style={s.th}>{t(k)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {children.map((c) => (
              <tr key={c.id}>
                <td style={s.td}>{c.id}</td>
                <td style={s.td}>{c.repo}</td>
                <td style={s.td}>{c.title}</td>
                <td style={s.td}>{c.status}</td>
                <td style={s.td}>{c.pr ?? t("none")}</td>
                <td style={s.td}>{c.dependsOn.length > 0 ? c.dependsOn.join(", ") : t("none")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
