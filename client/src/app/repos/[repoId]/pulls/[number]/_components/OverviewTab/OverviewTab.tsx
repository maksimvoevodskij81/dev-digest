"use client";

import React from "react";
import type { UseQueryResult } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared/contracts/brief-api.js";
import { SectionLabel } from "@devdigest/ui";
import { s } from "./styles";
import { IntentCard } from "./_components/IntentCard";
import { BlastCard } from "./_components/BlastCard";
import { PrBriefCard } from "./_components/PrBriefCard";
import type { PrBriefLatestReview } from "./_components/PrBriefCard/PrBriefCard";

interface OverviewTabProps {
  prBody: string | null | undefined;
  prId: string | null;
  brief: UseQueryResult<PrBriefResponse>;
  latestReview: PrBriefLatestReview | null;
  diffPaths: string[];
  onOpenFile: (path: string, line: number | null) => void;
}

export function OverviewTab({ prBody, prId, brief, latestReview, diffPaths, onOpenFile }: OverviewTabProps) {
  return (
    <>
      {prId && (
        <PrBriefCard
          prId={prId}
          brief={brief}
          latestReview={latestReview}
          diffPaths={diffPaths}
          onOpenFile={onOpenFile}
        />
      )}
      {prId && <IntentCard prId={prId} />}
      {prId && <BlastCard prId={prId} />}
      {prBody && (
        <section>
          <SectionLabel icon="MessageSquare">Description</SectionLabel>
          <div style={s.descriptionBox}>{prBody}</div>
        </section>
      )}
    </>
  );
}
