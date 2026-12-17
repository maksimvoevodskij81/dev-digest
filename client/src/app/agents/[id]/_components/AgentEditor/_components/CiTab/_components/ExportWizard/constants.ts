import type { CiTrigger } from "@devdigest/shared/contracts/ci-export";

export const STEP_KEYS = ["target", "preview", "configure", "install"] as const;
export const TRIGGERS: CiTrigger[] = ["opened", "synchronize", "reopened"];
export const DEFAULT_TRIGGERS: CiTrigger[] = ["opened", "synchronize"];
export const POST_MODES = [
  { value: "github_review", labelKey: "postAs.githubReview" },
  { value: "pr_comment", labelKey: "postAs.prComment" },
  { value: "none", labelKey: "postAs.none" },
] as const;
export const TARGETS = [
  { id: "gha", labelKey: "targets.gha", descKey: "targets.ghaDesc", enabled: true },
  { id: "circle", labelKey: "targets.circle", descKey: "targets.circleDesc", enabled: false },
  { id: "jenkins", labelKey: "targets.jenkins", descKey: "targets.jenkinsDesc", enabled: false },
  { id: "cli", labelKey: "targets.cli", descKey: "targets.cliDesc", enabled: false },
] as const;
