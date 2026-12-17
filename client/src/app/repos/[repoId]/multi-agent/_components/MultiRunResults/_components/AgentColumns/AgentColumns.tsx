"use client";

import type { AttributedFinding, MultiRun } from "@devdigest/shared/contracts/multi-agent";
import { AgentColumn } from "./_components/AgentColumn";
import { s } from "./styles";

export function AgentColumns({
  multiRun,
  findings,
  prNumber,
}: {
  multiRun: MultiRun;
  findings: AttributedFinding[];
  prNumber?: number;
}) {
  return (
    <div style={s.row}>
      {multiRun.runs.map((run, i) => (
        <AgentColumn
          key={run.run_id ?? `deleted-${i}`}
          run={run}
          findings={findings.filter((f) => f.attribution.run_id === run.run_id).map((f) => f.finding)}
          multiRunId={multiRun.id}
          prNumber={prNumber}
        />
      ))}
    </div>
  );
}
