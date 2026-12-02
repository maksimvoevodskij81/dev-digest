"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { useQueryClient } from "@tanstack/react-query";
import { SectionLabel, Button } from "@devdigest/ui";
import { DiffViewer, type DiffCommentApi, type DiffFindingApi } from "@/components/diff-viewer";
import {
  usePrComments,
  useCreatePrComment,
  usePrReviews,
  usePrActiveRuns,
  useFindingAction,
} from "@/lib/hooks/reviews";
import { useSmartDiff } from "@/lib/hooks/smart-diff";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { FindingCard } from "../FindingCard";
import { SmartDiffGroup } from "./_components/SmartDiffGroup";
import { buildGroupView, selectLatestFindings } from "./helpers";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview");
  const qc = useQueryClient();
  const { data: comments } = usePrComments(prId);
  const { data: reviews } = usePrReviews(prId);
  const { data: activeRuns } = usePrActiveRuns(prId);
  const { data: smart, isError: smartError } = useSmartDiff(prId);
  const create = useCreatePrComment(prId);
  const act = useFindingAction();
  // Shared toggle for GitHub comments and review findings; starts ON (D3).
  const [showComments, setShowComments] = React.useState(true);
  const [order, setOrder] = React.useState<"role" | "original">("role");

  // A finished run adds a review: refresh reviews + smart-diff counters (same key prefix).
  const activeCount = activeRuns?.length;
  const prevActive = React.useRef(0);
  React.useEffect(() => {
    if (activeCount === undefined) return;
    if (prevActive.current > 0 && activeCount === 0) {
      void qc.invalidateQueries({ queryKey: ["reviews", prId] });
    }
    prevActive.current = activeCount;
  }, [activeCount, prId, qc]);

  const commentCount = comments?.length ?? 0;
  const latestFindings = React.useMemo(() => selectLatestFindings(reviews ?? []), [reviews]);
  const findingsCount = latestFindings.length;
  const reviewed = (reviews ?? []).some((r) => r.kind === "review");

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const findingsApi: DiffFindingApi = {
    findings: latestFindings,
    show: showComments,
    renderFinding: (f) => (
      <FindingCard
        f={f}
        defaultExpanded
        onAction={(action, reply) =>
          act.mutate({ findingId: f.id, action, reply, prId: prId ?? undefined })
        }
        pending={act.isPending}
      />
    ),
  };

  const groups = React.useMemo(
    () => (smart && order === "role" ? buildGroupView(smart, files) : null),
    [smart, files, order],
  );
  const grouped = order === "role" && groups !== null;
  const toggleCount = commentCount + findingsCount;

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          <div style={{ display: "flex", gap: 8 }}>
            <Button
              kind="ghost"
              size="sm"
              icon="Code"
              onClick={() => setOrder((o) => (o === "role" ? "original" : "role"))}
            >
              {order === "role" ? t("smartDiff.originalOrder") : t("smartDiff.groupByRole")}
            </Button>
            {toggleCount > 0 ? (
              <Button
                kind="ghost"
                size="sm"
                icon={showComments ? "EyeOff" : "Eye"}
                onClick={() => setShowComments((v) => !v)}
              >
                {showComments
                  ? t("smartDiff.hideComments", { count: toggleCount })
                  : t("smartDiff.showComments", { count: toggleCount })}
              </Button>
            ) : null}
          </div>
        }
      >
        Files changed · {filesCount} files
      </SectionLabel>
      {reviews && !reviewed ? <p>{t("smartDiff.notReviewed")}</p> : null}
      {order === "role" && smartError ? <p>{t("smartDiff.loadError")}</p> : null}
      {grouped ? (
        groups.map((g) => (
          <SmartDiffGroup
            key={g.role}
            role={g.role}
            files={g.files}
            findingFiles={g.findingFiles}
            collapsed={g.collapsed}
            reviewed={reviewed}
            commenting={commenting}
            findings={findingsApi}
          />
        ))
      ) : (
        <DiffViewer files={files} commenting={commenting} findings={findingsApi} />
      )}
    </section>
  );
}
