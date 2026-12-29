import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonRunJob } from "@devdigest/shared/contracts/mason";
import masonCommon from "../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ open: [] as object[], pr: {} as Record<string, unknown>, prHook: (_: string) => {}, traps: [] as object[], runs: {} as object, decide: {} as Record<string, unknown>, cancel: vi.fn(), error: vi.fn(), notStarted: (_: string) => {} }));
vi.mock("@/lib/hooks/mason", () => ({
  useMasonTicket: () => ({ data: { traps: h.traps, next: null, open: h.open } }),
  usePrDecisionMason: (_key: string, onNotStarted: (why: string) => void) => {
    h.prHook = onNotStarted;
    return h.pr;
  },
  useMasonRuns: () => ({ data: h.runs }),
  useDecideMason: (_key: string, onNotStarted: (why: string) => void) => {
    h.notStarted = onNotStarted;
    return h.decide;
  },
  useRefreshWhenRunEnds: () => {},
  useCancelMasonRun: () => ({ mutate: h.cancel, isPending: false }),
}));
vi.mock("@/lib/toast", () => ({ notify: { error: h.error } }));

import { MasonDecisionBar, MasonRunPanel } from "./index";

const translated = vi.hoisted(() => new Set<string>());
vi.mock("@/components/translate", () => ({ Translate: ({ text }: { text: string }) => { translated.add(text); return null; } }));

const job = (over: Partial<MasonRunJob> = {}): MasonRunJob => ({ jobId: "j", key: "ABC-1", state: "running", exitCode: null, tail: "", startedAt: "x", ...over });
const wrap = (ui: React.ReactNode) => <NextIntlClientProvider locale="en" messages={{ masonCommon }}>{ui}</NextIntlClientProvider>;
const show = (ui: React.ReactNode) => render(wrap(ui));
const bar = (choices = ["approve", "reject"]) => show(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-2", kind: "ready_to_push", title: "Push it?", choices }} />);

beforeEach(() => {
  h.traps = [];
  h.open = [];
  h.pr = { mutate: vi.fn(), isPending: false, isError: false };
  h.runs = { writesEnabled: true, jobs: [] };
  h.decide = { mutate: vi.fn(), isPending: false };
  h.cancel.mockClear();
  h.error.mockClear();
});
afterEach(cleanup);

describe("MasonDecisionBar", () => {
  it("one click sends the decision with the title the owner saw", () => {
    bar();
    fireEvent.click(screen.getByRole("button", { name: "Reject ABC-1-2" }));
    // expected: reject of exactly this item, no close confirmation
    expect((h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toEqual({ itemId: "ABC-1-2", reject: true, title: "Push it?", confirmClose: false });
    // expected: the page says before the click that a run follows and can cost money
    expect(screen.getByText(/can cost money/)).toBeTruthy();
  });

  it("asks twice when the run may close the ticket", () => {
    h.traps = [{ code: "RUN_CLOSES_TICKET", say: "A run may close the ticket" }];
    bar();
    fireEvent.click(screen.getByRole("button", { name: "Approve ABC-1-2" }));
    // expected: the first click only warns
    expect(h.decide.mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("may close ABC-1");
    // expected: the first button in the row is now Cancel and focus is on the warning, so a double click or Enter is safe
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Cancel", "Approve, the ticket may close"]);
    expect(document.activeElement).toBe(screen.getByRole("alert"));
    fireEvent.click(screen.getByRole("button", { name: "Approve, the ticket may close" }));
    // expected: the second button sends the confirmation
    expect((h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![0]).toMatchObject({ confirmClose: true });
  });

  it("disables the buttons while the ticket runs, and hides them when the switch is off", () => {
    h.runs = { writesEnabled: true, jobs: [job()] };
    bar();
    // expected: no second action on a running ticket
    expect((screen.getByRole("button", { name: "Approve ABC-1-2" }) as HTMLButtonElement).disabled).toBe(true);
    cleanup();
    h.runs = { writesEnabled: false, jobs: [] };
    bar();
    // expected: no buttons at all
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows other choices as a command, never as a button", () => {
    bar(["approve", "reject-note"]);
    // expected: only Approve is a button, the note needs the terminal
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(screen.getByText(/approve ABC-1-2 --reject --note/)).toBeTruthy();
  });

  it("says when the decision is saved but no run was started", () => {
    bar();
    h.notStarted("closes_ticket");
    // expected: a visible message with the ticket
    expect(h.error.mock.calls[0]![0]).toContain("ABC-1 was not run");
  });
});

describe("MasonRunPanel", () => {
  it("shows the output and can stop a running ticket", () => {
    h.runs = { writesEnabled: true, jobs: [job(), job({ jobId: "k", key: "XYZ-9", state: "failed", exitCode: 3, tail: "<b>locked</b>" })] };
    show(<MasonRunPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    // expected: only the running ticket has Stop
    expect(h.cancel).toHaveBeenCalledWith("ABC-1");
    // expected: the output is text, not HTML, with the exit code
    expect(screen.getByText("<b>locked</b>")).toBeTruthy();
    expect(screen.getByText("exit code 3")).toBeTruthy();
    cleanup();
    show(<MasonRunPanel ticketKey="ABC-1" />);
    // expected: the ticket page shows only its own run
    expect(screen.queryByText(/XYZ-9/)).toBeNull();
  });
});

const SHA = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const decision = (over: object = {}) => ({ child: "c1", sha: SHA, number: 12, url: "https://example.test/pr/12", recommend: "merge", why: "All checks are green.", ask: "", open: [], fixed: [], recheck: [], ...over });
const prBarUi = () => wrap(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-5", kind: "pr_decision", title: "PR ready", choices: ["approve", "reject"] }} />);
const prBar = (d: object | null = decision()) => {
  h.open = [{ id: "ABC-1-5", kind: "pr_decision", child: "c1", title: "PR ready", createdAt: "x", files: [], choices: ["approve", "reject"], depth: "short", decision: d ?? undefined }];
  return render(prBarUi());
};
const pick = (name: RegExp) => fireEvent.click(screen.getByRole("radio", { name }));
const sent = () => (h.pr.mutate as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);

describe("while Mason works on the ticket", () => {
  it("says it runs instead of a warning, and takes no decision", () => {
    h.traps = [{ code: "LOCKED", say: "Another flow-engine process is working" }];
    render(wrap(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-2", kind: "ready_to_push", title: "Send c1?", choices: ["approve", "reject"] }} />));
    // the lock is Mason himself: no "Careful: another process"
    expect(screen.queryByText(/Another flow-engine process/)).toBeNull();
    expect(screen.getByText("This ticket is running now.")).toBeInTheDocument();
    // a run started in the terminal blocks the buttons too
    expect(screen.getByRole("button", { name: /^Approve/ })).toBeDisabled();
  });
});

describe("PrDecisionPanel", () => {
  it("shows Mason's advice first and makes the recommended button the primary one", () => {
    prBar(decision({ recommend: "finish", why: "One small gap.", ask: "Add the missing test" }));
    // expected: the recommendation and its reason come before any button
    const text = document.body.textContent ?? "";
    expect(text.indexOf("Mason recommends: Request changes")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("Mason recommends: Request changes")).toBeLessThan(text.indexOf("One small gap."));
    expect(text.indexOf("One small gap.")).toBeLessThan(text.indexOf("Merge"));
    // expected: one translation of the whole advice, with what Mason would ask for
    expect([...translated]).toContain("Mason recommends: Request changes\nOne small gap.\nMason would do: Add the missing test");
    // expected: a link to the PR, and no plain Approve or Reject for this kind
    expect(screen.getByRole("link", { name: "Open PR #12 on GitHub" }).getAttribute("href")).toBe("https://example.test/pr/12");
    expect(screen.queryByRole("button", { name: /Approve|Reject/ })).toBeNull();
    // expected: the recommended choice is picked, and only its button is on the page
    expect(screen.getAllByRole("radio").map((x) => (x as HTMLInputElement).checked)).toEqual([false, true, false]);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Send to Mason"]);
  });

  it("an unknown recommendation picks nothing, and changing the choice cancels an open merge confirm", () => {
    prBar(decision({ recommend: "wait" }));
    // expected: no button until the owner chooses
    expect(screen.queryByRole("button")).toBeNull();
    pick(/^Merge/);
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    pick(/^Recheck/);
    pick(/^Merge/);
    // expected: back at the first step, nothing sent
    expect(screen.queryByRole("alert")).toBeNull();
    expect(sent()).toEqual([]);
  });

  it("lists open risks, keeps fixed ones in a closed block", () => {
    prBar(decision({ open: ["Race in the cache"], fixed: ["Typo in the label"] }));
    // expected: the open risk is visible
    expect(screen.getByText("Race in the cache")).toBeTruthy();
    // expected: the fixed risk sits in a details block that starts closed
    const details = screen.getByText("Fixed risks (1)").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(details.textContent).toContain("Typo in the label");
  });

  it("merge without a risk asks first, names the PR and the short sha, then sends no accept-risk", () => {
    prBar();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    // expected: the first click only asks, with the PR number and the 8 character sha
    expect(h.pr.mutate).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("Merge PR #12 at a1b2c3d4?");
    fireEvent.click(screen.getByRole("button", { name: "Yes, merge #12 (a1b2c3d4)" }));
    // expected: the full sha and acceptRisk false
    expect(sent()).toEqual([{ action: "merge", child: "c1", sha: SHA, acceptRisk: false }]);
  });

  it("merge with an open risk has its own text and sends accept-risk only after the confirm", () => {
    prBar(decision({ open: ["Race in the cache"] }));
    // expected: the button says that the risk is accepted
    fireEvent.click(screen.getByRole("button", { name: "Merge, I accept the risk" }));
    expect(h.pr.mutate).not.toHaveBeenCalled();
    // expected: the confirm names the PR and the sha, and Cancel is the first button
    expect(screen.getByRole("alert").textContent).toContain("PR #12 at a1b2c3d4 with the open risks");
    expect(screen.getAllByRole("button").map((b) => b.textContent).slice(0, 2)).toEqual(["Cancel", "Yes, merge #12 (a1b2c3d4) and accept the risk"]);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    // expected: cancelling sends nothing
    expect(h.pr.mutate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Merge, I accept the risk" }));
    fireEvent.click(screen.getByRole("button", { name: /and accept the risk/ }));
    expect(sent()).toEqual([{ action: "merge", child: "c1", sha: SHA, acceptRisk: true }]);
  });

  it("a poll does not take the focus back, and new risks close an open merge confirm", () => {
    const view = prBar();
    fireEvent.click(screen.getByRole("button", { name: "Merge" }));
    const yes = screen.getByRole("button", { name: /^Yes, merge/ });
    yes.focus();
    view.rerender(prBarUi());
    // expected: the keyboard stays on the button
    expect(document.activeElement).toBe(yes);
    h.open = [{ ...h.open[0], decision: decision({ open: ["Race in the cache"] }) }];
    view.rerender(prBarUi());
    // expected: the owner confirmed no risk, so he is asked again and nothing is sent
    expect(screen.queryByRole("button", { name: /^Yes, merge/ })).toBeNull();
    expect(screen.getByRole("button", { name: "Merge, I accept the risk" })).toBeTruthy();
    expect(sent()).toEqual([]);
  });

  it("prefills the field of the recommended action only, and Finish is off while empty", () => {
    prBar(decision({ recommend: "recheck", ask: "Is the cache safe?" }));
    // expected: Recheck is picked and prefilled with Mason's question
    expect((screen.getByLabelText("Your question about this PR") as HTMLTextAreaElement).value).toBe("Is the cache safe?");
    fireEvent.click(screen.getByRole("button", { name: "Ask Mason" }));
    expect(sent()).toEqual([{ action: "recheck", child: "c1", sha: SHA, text: "Is the cache safe?" }]);
    pick(/^Request changes/);
    const finish = screen.getByLabelText("What must change?") as HTMLTextAreaElement;
    // expected: Finish is empty, cannot be sent, and takes at most 500 characters
    expect(finish.value).toBe("");
    expect((screen.getByRole("button", { name: "Send to Mason" }) as HTMLButtonElement).disabled).toBe(true);
    expect(finish.maxLength).toBe(500);
    fireEvent.change(finish, { target: { value: "  Add\na test  " } });
    fireEvent.click(screen.getByRole("button", { name: "Send to Mason" }));
    // expected: one trimmed line goes with child and sha
    expect(sent()[1]).toEqual({ action: "finish", child: "c1", sha: SHA, text: "Add a test" });
  });

  it("does not send a text that begins with a dash", () => {
    prBar(decision({ recommend: "finish", ask: "--accept-risk" }));
    // expected: the button is off and a hint says why
    expect((screen.getByRole("button", { name: "Send to Mason" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("Start with a word, not with a dash.")).toBeTruthy();
  });

  it("links the place of a risk to the file at the commit of the PR", () => {
    const open = ["A guest sees it. (src/a.ts:10-12)", "Moved from https://x.test/b/c.ts:3, port host.com:443"];
    prBar(decision({ url: "https://github.com/o/r/pull/12", open }));
    // expected: one link, pinned to the commit; a web address in the text is not a file
    const links = screen.getAllByRole("link").filter((l) => l.getAttribute("href")?.includes("/blob/"));
    expect(links.map((l) => [l.textContent, l.getAttribute("href")])).toEqual([["src/a.ts:10-12", `https://github.com/o/r/blob/${SHA}/src/a.ts#L10-L12`]]);
    cleanup();
    prBar(decision({ url: "https://example.test/pr/12", open }));
    // expected: a PR that is not on github.com gives plain text
    expect(screen.queryByRole("link", { name: /src\/a/ })).toBeNull();
    expect(screen.getByText(open[0]!)).toBeTruthy();
  });

  it("shows progress while a recheck runs, and the answers with their places", () => {
    h.pr = { mutate: vi.fn(), isPending: true, isError: false, variables: { action: "recheck" } };
    prBar(decision({ recheck: [{ question: "Is it safe?", answer: "Yes, locked.", refs: ["src/a.ts:10"] }] }));
    // expected: a status line, and every button is off so there is no double submit
    expect(screen.getByRole("status").textContent).toContain("can take a few minutes");
    expect((screen.getByRole("button", { name: "Merge" }) as HTMLButtonElement).disabled).toBe(true);
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    // expected: the earlier answer and its refs are listed
    expect(screen.getByText("Yes, locked.")).toBeTruthy();
    expect(screen.getByText(/src\/a\.ts:10/)).toBeTruthy();
  });

  it("shows the engine's refusal in plain words", () => {
    h.pr = { mutate: vi.fn(), isPending: false, isError: true, error: new Error("the open decision is for a1b2c3d4, not 11111111: read it again") };
    prBar();
    // expected: the message is on the page as an alert
    expect(screen.getByRole("alert").textContent).toContain("read it again");
  });

  it("says when a merge is only pending", () => {
    prBar();
    h.prHook("merge_pending");
    // expected: a visible message, not a silent success
    expect(h.error.mock.calls[0]![0]).toContain("not merged yet");
  });

  it("shows only the text for an old engine, and no buttons when the switch is off", () => {
    prBar(null);
    // expected: no PR buttons, no fields, and no Approve or Reject
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("textbox")).toBeNull();
    // expected: the owner still reads what waits for him
    expect(screen.getByText("PR ready")).toBeTruthy();
    cleanup();
    h.runs = { writesEnabled: false, jobs: [] };
    prBar();
    // expected: the advice is read-only
    expect(screen.getByText("All checks are green.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
