"use client";

import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { useMasonBoard, useMasonRuns, useMasonTicketAction } from "@/lib/hooks/mason";
import { RestartButton } from "./RestartButton";

/** Archive, restore and start over on the ticket page. Nothing for a finished ticket, or when the buttons are off. */
export function TicketActions({ ticketKey }: { ticketKey: string }) {
  const t = useTranslations("masonCommon.ticketActions");
  const router = useRouter();
  const board = useMasonBoard().data;
  const runs = useMasonRuns().data;
  const action = useMasonTicketAction();
  const closed = board?.closed?.find((x) => x.key === ticketKey);
  const active = board?.tickets.find((x) => x.key === ticketKey && x.stage !== "done");
  if (!board?.closed || !runs?.writesEnabled || (!closed && !active)) return null;
  const running = runs.jobs.some((j) => j.key === ticketKey && j.state === "running");
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6 }}>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <Button
          size="sm"
          kind={closed ? "primary" : "secondary"}
          loading={action.isPending}
          disabled={running}
          onClick={() => action.mutate({ key: ticketKey, action: closed ? "restore" : "archive" })}
        >
          {closed ? t("restore") : t("archive")}
        </Button>
        {/* The new start has no page until Mason writes its first step, the board shows it at once. */}
        {(closed ?? active)?.canRestart && !running && <RestartButton ticketKey={ticketKey} onDone={() => router.push("/mason")} />}
      </div>
      {closed && <span role="status" style={{ fontSize: 13, color: "var(--text-secondary)" }}>{t("isArchived")}</span>}
      {action.isError && <span role="alert" style={{ fontSize: 13, color: "var(--crit)" }}>{t("failed", { message: action.error.message })}</span>}
    </div>
  );
}
