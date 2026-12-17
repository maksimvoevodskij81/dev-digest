"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import type { Agent } from "@devdigest/shared";
import type { CiInstallationDetail } from "@devdigest/shared/contracts/ci-export";
import { CiRunDrawer } from "@/components/ci-run-drawer";
import { CiRunsTable } from "@/components/ci-runs-table";
import { useCiInstallations, useCiRuns } from "@/lib/hooks/ci";
import { ExportWizard } from "./_components/ExportWizard";
import { InstallationsList } from "./_components/InstallationsList";
import { FailOnSelect } from "./_components/FailOnSelect";

/** CI tab of the agent editor. `?wizard=1` opens the Export Wizard on load. */
export function CiTab({ agent }: { agent: Agent }) {
  const t = useTranslations("ci.ciTab");
  const tr = useTranslations("ci.runs");
  const router = useRouter();
  const search = useSearchParams();
  // Initial state only: later renders must not reopen it after close.
  const [wizard, setWizard] = React.useState<{ installation?: CiInstallationDetail } | null>(
    search.get("wizard") === "1" ? {} : null,
  );
  const [openRunId, setOpenRunId] = React.useState<string | null>(null);
  const installs = useCiInstallations(agent.id);
  const runs = useCiRuns({ agent_id: agent.id });

  const close = () => {
    setWizard(null);
    if (search.get("wizard")) {
      // Drop the param so a tab switch (which remounts this tab) does not reopen the wizard.
      const sp = new URLSearchParams(search.toString());
      sp.delete("wizard");
      router.replace(`/agents/${agent.id}?${sp.toString()}`);
    }
  };

  const items = installs.data ?? [];
  const runItems = runs.data?.items ?? [];
  const openRun = runItems.find((r) => r.id === openRunId);
  return (
    <div style={{ padding: 28, display: "flex", flexDirection: "column", gap: 24 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ flex: 1 }}>
          <h2 style={{ margin: 0, fontSize: 16 }}>{t("heading")}</h2>
          <p style={{ margin: 0, color: "var(--text-secondary)" }}>{t("subtitle")}</p>
        </div>
        <Button kind="primary" icon="Plus" onClick={() => setWizard({})}>
          {t("addToCi")}
        </Button>
      </div>

      <section>
        <h3 style={{ fontSize: 14 }}>{t("installations")}</h3>
        {installs.isError && (
          <div role="alert" style={{ display: "flex", gap: 12, alignItems: "center" }}>
            {t("error")}
            <Button kind="secondary" size="sm" onClick={() => installs.refetch()}>
              {t("retry")}
            </Button>
          </div>
        )}
        {installs.isLoading ? (
          <p>{t("loading")}</p>
        ) : items.length > 0 ? (
          <>
            <InstallationsList installations={items} onUpdate={(installation) => setWizard({ installation })} />
            <p style={{ color: "var(--text-secondary)", fontSize: 12 }}>{t("requiredCheckNote")}</p>
          </>
        ) : (
          !installs.isError && <p>{t("empty")}</p>
        )}
      </section>

      <FailOnSelect agent={agent} />

      <section>
        <h3 style={{ fontSize: 14 }}>{t("runHistory")}</h3>
        {runs.isError && <div role="alert">{tr("error")}</div>}
        {runItems.length > 0 ? (
          <>
            <CiRunsTable runs={runItems} onOpen={setOpenRunId} />
            {runs.hasNextPage && (
              <Button kind="secondary" size="sm" onClick={() => runs.fetchNextPage()} disabled={runs.isFetchingNextPage}>
                {tr("loadMore")}
              </Button>
            )}
          </>
        ) : (
          !runs.isLoading && !runs.isError && <p>{t("runHistoryEmpty")}</p>
        )}
      </section>

      {openRun && <CiRunDrawer run={openRun} onClose={() => setOpenRunId(null)} />}
      {wizard && (
        <ExportWizard
          agent={agent}
          onClose={close}
          initialStep={wizard.installation ? 1 : 0}
          installation={wizard.installation}
        />
      )}
    </div>
  );
}
