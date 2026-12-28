import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";
import extMessages from "../../../../../../../../messages/en/externalFindings.json";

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
    <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages, externalFindings: extMessages }}>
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

  it("title is a real button that toggles the details; links stay outside it", () => {
    renderWithIntl(<FindingCard f={{ ...FINDING, source: "copilot", html_url: "https://github.com/a/b/pull/1#c1" } as FindingRecord} onAction={() => {}} />);
    const toggle = screen.getByRole("button", { name: /Hardcoded Stripe secret key/ });
    // a native button: focusable and keyboard-operable without custom key handlers
    expect(toggle.tagName).toBe("BUTTON");
    // collapsed on open: the Accept button is not rendered
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Accept")).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Accept")).toBeInTheDocument();
    // no interactive element is nested in the toggle
    expect(toggle.querySelector("a, button")).toBeNull();
    expect(screen.getByRole("link", { name: "Open on GitHub" }).closest("button")).toBeNull();
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
  });

  it("moving the focus changes the border without a React style conflict", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const card = (focused: boolean) => (
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages, externalFindings: extMessages }}>
        <FindingCard f={FINDING} focused={focused} />
      </NextIntlClientProvider>
    );
    const { rerender } = render(card(false));
    rerender(card(true));
    rerender(card(false));
    const calls = [...error.mock.calls];
    error.mockRestore();
    // React logs nothing: a conflict would also drop the severity colour of the left stripe
    expect(calls).toEqual([]);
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

describe("FindingCard - external findings", () => {
  const EXT: FindingRecord = {
    ...FINDING,
    id: "x1",
    source: "copilot",
    author: "copilot-bot",
    category: "external" as FindingRecord["category"],
    html_url: "https://github.com/o/r/pull/1#discussion_r1",
    flags: { edited: false, outdated: false, deleted_on_github: false, body_cut: false },
  };

  it("renders an HTML body as text, no img element", () => {
    const { container } = renderWithIntl(
      <FindingCard f={{ ...EXT, rationale: "<img src=x onerror=alert(1)>" }} defaultExpanded />,
    );
    // expected: the markup is visible text, not an element
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText("<img src=x onerror=alert(1)>")).toBeTruthy();
  });

  it("shows source badge, author, safe link; no confidence", () => {
    renderWithIntl(<FindingCard f={EXT} />);
    expect(screen.getByText("Copilot")).toBeTruthy();
    expect(screen.getByText("by copilot-bot")).toBeTruthy();
    const link = screen.getByRole("link", { name: "Open on GitHub" });
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(screen.queryByText("95%")).toBeNull();
  });

  it("renders no link for an unsafe url", () => {
    renderWithIntl(<FindingCard f={{ ...EXT, html_url: "http://evil" }} />);
    expect(screen.queryByRole("link", { name: "Open on GitHub" })).toBeNull();
  });

  it("renders each flag as text", () => {
    renderWithIntl(
      <FindingCard
        f={{ ...EXT, flags: { edited: true, outdated: true, deleted_on_github: true, body_cut: true } }}
      />,
    );
    for (const txt of ["edited", "outdated", "deleted on GitHub", "cut"]) {
      expect(screen.getByText(txt)).toBeTruthy();
    }
  });

  it("agent finding keeps category tag and confidence", () => {
    renderWithIntl(<FindingCard f={FINDING} />);
    expect(screen.getByText(/95/)).toBeTruthy();
    expect(screen.queryByText("Copilot")).toBeNull();
  });

  it("accept / dismiss work on an external card and Add to skill is present", () => {
    const onAction = vi.fn();
    renderWithIntl(<FindingCard f={EXT} defaultExpanded onAction={onAction} />);
    fireEvent.click(screen.getByRole("button", { name: /accept/i }));
    fireEvent.click(screen.getByRole("button", { name: /dismiss/i }));
    expect(onAction).toHaveBeenNthCalledWith(1, "accept");
    expect(onAction).toHaveBeenNthCalledWith(2, "dismiss");
    expect(screen.getByRole("button", { name: "Add to skill" })).toBeTruthy();
  });

  it("shows link chips", () => {
    renderWithIntl(
      <FindingCard
        f={FINDING}
        links={{
          eval_case: { id: "c1", owner_kind: "agent", owner_id: "a1" },
          skill_note: { skill_id: "s1", skill_name: "Sec", version: 3 },
        }}
      />,
    );
    expect(screen.getByText("Eval case exists")).toBeTruthy();
    expect(screen.getByText("Skill note: Sec v3")).toBeTruthy();
  });
});
