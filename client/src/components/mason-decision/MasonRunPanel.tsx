"use client";

import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useCancelMasonRun, useMasonRuns, useRefreshWhenRunEnds } from "@/lib/hooks/mason";
import { Translate } from "@/components/translate";
import { s } from "./styles";

/** Runs started from the cockpit, all, of one ticket, or all but the given ones. The output is shown as plain text. */
export function MasonRunPanel({ ticketKey, hide = [] }: { ticketKey?: string; hide?: string[] }) {
  const t = useTranslations("masonCommon.run");
  const all = useMasonRuns().data?.jobs ?? [];
  useRefreshWhenRunEnds(all);
  const jobs = all.filter((j) => (!ticketKey || j.key === ticketKey) && !hide.includes(j.key));
  const cancel = useCancelMasonRun();
  if (jobs.length === 0) return null;
  return (
    <section aria-label={t("title")} style={s.bar}>
      {jobs.map((j) => (
        <div key={j.jobId} style={s.job}>
          <div style={s.row}>
            <strong role="status">{t(`state.${j.state}`, { key: j.key })}</strong>
            {j.exitCode !== null && j.exitCode !== 0 && <span style={s.note}>{t("exit", { code: j.exitCode })}</span>}
            {j.state === "running" && (
              <Button size="sm" disabled={cancel.isPending} onClick={() => cancel.mutate(j.key)}>
                {t("cancel")}
              </Button>
            )}
          </div>
          {j.tail && <pre style={s.tail}>{j.tail}</pre>}
          {j.state !== "running" && <Translate text={j.tail} />}
        </div>
      ))}
    </section>
  );
}
