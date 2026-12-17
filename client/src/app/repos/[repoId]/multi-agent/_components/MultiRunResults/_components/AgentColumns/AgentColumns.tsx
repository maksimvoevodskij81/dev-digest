"use client";

import type { MultiRun } from "@devdigest/shared/contracts/multi-agent";
import { AgentColumn } from "./_components/AgentColumn";
import { s } from "./styles";

export function AgentColumns({ multiRun, prNumber }: { multiRun: MultiRun; prNumber?: number }) {
  return (
    <div style={s.row}>
      {multiRun.runs.map((run, i) => (
        <AgentColumn
          key={run.run_id ?? `deleted-${i}`}
          run={run}
          multiRunId={multiRun.id}
          prNumber={prNumber}
        />
      ))}
    </div>
  );
}
