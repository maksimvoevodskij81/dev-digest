import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

let draftResponse: unknown;
const refetch = vi.fn();
const draftHook = vi.fn();
vi.mock("next/navigation", () => ({ useParams: () => ({ repoId: "repo-9" }) }));
vi.mock("../../../../../../../lib/hooks/eval", () => ({
  useEvalDraft: (id: string, enabled: boolean) => {
    draftHook(id, enabled);
    return { data: draftResponse, isError: false, error: null, refetch };
  },
}));
// The editor has its own tests; here only the props the card passes matter.
vi.mock("../../../../../../../components/eval-case-editor", () => ({
  EvalCaseEditor: (p: {
    caseId?: string;
    draft?: { expected: { expectations: { kind: string }[] }; name: string };
    sourceHref?: string | null;
    onRegenerate?: () => unknown;
  }) => (
    <div role="dialog">
      <span>{p.caseId ? `edit ${p.caseId}` : `new ${p.draft?.name}`}</span>
      <span>{p.draft?.expected.expectations[0]?.kind}</span>
      <span>href:{String(p.sourceHref)}</span>
      <button onClick={() => p.onRegenerate?.()}>regen</button>
    </div>
  ),
}));

import { FindingCard } from "./FindingCard";

afterEach(() => {
  cleanup();
  draftResponse = undefined;
  refetch.mockReset();
  draftHook.mockReset();
});

const FINDING: FindingRecord = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded Stripe secret key",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A **live** Stripe key is committed in source.",
  suggestion: "Move the key to an environment variable.",
  confidence: 0.95,
  kind: "finding",
  trifecta_components: null,
  evidence: null,
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages }}>
      {ui}
    </NextIntlClientProvider>,
  );
}

describe("FindingCard (smoke, both themes)", () => {
  (["dark", "light"] as const).forEach((theme) => {
    it(`renders severity + file:line + rationale in ${theme}`, () => {
      renderWithIntl(
        <div data-theme={theme}>
          <FindingCard f={FINDING} defaultExpanded onAction={() => {}} />
        </div>,
      );
      expect(screen.getByText("Hardcoded Stripe secret key")).toBeInTheDocument();
      expect(screen.getByText("src/config.ts:11")).toBeInTheDocument();
      // category label is shown alongside the severity badge
      expect(screen.getByText("security")).toBeInTheDocument();
    });
  });

  it("fires accept/dismiss actions", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByText("Accept"));
    expect(onAction).toHaveBeenCalledWith("accept");
    fireEvent.click(screen.getByText("Dismiss"));
    expect(onAction).toHaveBeenCalledWith("dismiss");
  });
});

describe("FindingCard - Turn into eval case", () => {
  const src = (over = {}) => ({
    kind: "finding", finding_id: "f1", review_id: "r1", pr_id: "p1", pr_number: 7,
    repo: "acme/pay", head_sha: "abc", decision: "accepted", edited: false, ...over,
  });
  const draft = (kind: string) => ({
    existing_case: null,
    draft: {
      owner_kind: "agent", owner_id: "ag1", name: "hardcoded-key", source: src(),
      expected: { strict: false, expectations: [{ kind }] },
    },
  });

  it("open finding -> disabled with hint", () => {
    renderWithIntl(<FindingCard f={FINDING} defaultExpanded />);
    const btn = screen.getByRole("button", { name: "Turn into eval case" });
    expect(btn).toBeDisabled();
    expect(screen.getByText("Accept or dismiss the finding first")).toBeInTheDocument();
    fireEvent.click(btn);
    expect(draftHook).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("accepted -> editor with must_find, PR link and regenerate", () => {
    draftResponse = draft("must_find");
    renderWithIntl(
      <FindingCard f={{ ...FINDING, accepted_at: "2026-12-09T10:00:00Z" }} defaultExpanded />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    expect(screen.getByText("new hardcoded-key")).toBeInTheDocument();
    expect(screen.getByText("must_find")).toBeInTheDocument();
    expect(screen.getByText("href:/repos/repo-9/pulls/7")).toBeInTheDocument();
    fireEvent.click(screen.getByText("regen"));
    expect(refetch).toHaveBeenCalled();
  });

  it("dismissed -> editor with must_not_flag; source gone -> null href", () => {
    const d = draft("must_not_flag");
    d.draft.source = src({ pr_number: null, decision: "dismissed" });
    draftResponse = d;
    renderWithIntl(
      <FindingCard f={{ ...FINDING, dismissed_at: "2026-12-09T10:00:00Z" }} defaultExpanded />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    expect(screen.getByText("must_not_flag")).toBeInTheDocument();
    expect(screen.getByText("href:null")).toBeInTheDocument();
  });

  it("existing case -> edit mode", () => {
    draftResponse = {
      existing_case: { id: "case-1", owner_kind: "agent", owner_id: "ag1", source: src() },
      draft: null,
    };
    renderWithIntl(
      <FindingCard f={{ ...FINDING, accepted_at: "2026-12-09T10:00:00Z" }} defaultExpanded />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Turn into eval case" }));
    expect(screen.getByText("edit case-1")).toBeInTheDocument();
  });
});
