import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonRunJob } from "@devdigest/shared/contracts/mason";
import masonCommon from "../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ decided: [] as string[], byEngine: [] as { id: string }[], open: [] as object[],pr: {} as Record<string, unknown>, prHook: (_: string) => {}, traps: [] as object[], runs: {} as object, decide: {} as Record<string, unknown>, cancel: vi.fn(), error: vi.fn(), success: vi.fn(), notStarted: (_: string) => {} }));
vi.mock("@/lib/hooks/mason", () => ({
  useMasonTicket: () => ({ data: { traps: h.traps, next: null, open: h.open, decidedNotHandled: h.decided, engineDecided: h.byEngine } }),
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
vi.mock("@/lib/toast", () => ({ notify: { error: h.error, success: h.success } }));

import { headingKind, prStep } from "./helpers";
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
  h.decided = [];
  h.byEngine = [];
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

  it("a failed step offers Try again and Stop the ticket, sent as approve and reject", () => {
    show(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-2", kind: "stage_failed", title: "Stage build failed", choices: ["approve", "reject"] }} />);
    fireEvent.click(screen.getByRole("button", { name: "Try again: ABC-1-2" }));
    fireEvent.click(screen.getByRole("button", { name: "Stop the ticket: ABC-1-2" }));
    expect((h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0].reject)).toEqual([false, true]);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Try again", "Stop the ticket"]);
    expect(screen.getByRole("button", { name: "Stop the ticket: ABC-1-2" })).toHaveAccessibleDescription(/Parks the ticket/);
    expect(screen.getByText(/can cost money/)).toBeTruthy();
    cleanup();
    // any other kind keeps its words
    bar();
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Approve", "Reject"]);
  });

  const gate = (cause?: string, choices = ["approve", "reject"]) => show(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-2", kind: "gate_red", title: "Gate", choices, cause }} />);
  const names = () => screen.getAllByRole("button").map((b) => b.textContent);
  const decisions = () => (h.decide.mutate as ReturnType<typeof vi.fn>).mock.calls.map((c) => [c[0].reject, c[0].noDevdigest === true]);

  it("a PR that DevDigest did not check: three buttons, going on without it is the main one", () => {
    gate("devdigest_sync", ["approve", "approve-no-devdigest", "reject"]);
    expect(names()).toEqual(["Check again", "Go on without DevDigest", "Stop work on this PR"]);
    const skip = screen.getByRole("button", { name: "Go on without DevDigest: ABC-1-2" });
    expect(skip).toHaveAccessibleDescription("The GitHub checks and your colleagues decide. Nothing is merged.");
    expect(screen.getByText(/Your API key pays for it/)).toBeTruthy();
    for (const b of screen.getAllByRole("button")) fireEvent.click(b);
    expect(decisions()).toEqual([[false, false], [false, true], [true, false]]);
    // a button now, so no terminal command for it
    expect(screen.queryByText(/--no-devdigest/)).toBeNull();
  });

  it("a red PR has two buttons, a closed one only Got it", () => {
    gate("ci_red");
    expect(names()).toEqual(["Check again", "Stop work on this PR"]);
    expect(screen.getByText("Mason reads the GitHub checks again.")).toBeTruthy();
    cleanup();
    gate("pr_closed");
    expect(names()).toEqual(["Got it"]);
    fireEvent.click(screen.getByRole("button", { name: "Got it: ABC-1-2" }));
    expect(decisions()).toEqual([[false, false]]);
  });

  it("says a PR is red only when a GitHub check is", () => {
    const of = (cause?: string) => masonCommon.kind[headingKind({ kind: "gate_red", cause }) as keyof typeof masonCommon.kind];
    expect(["ci_red", "devdigest_down", "devdigest_critical", "head_changed", undefined].map(of)).toEqual([
      "The PR is red", "DevDigest did not check this PR", "DevDigest found a problem", "Mason needs a decision on this PR", "Mason needs a decision on this PR",
    ]);
  });

  it("hides decided-but-not-applied only when the engine decided all of it", () => {
    h.traps = [{ code: "RUN_TO_APPLY", say: "Decided but not applied yet" }];
    h.decided = ["ABC-1-1"];
    h.byEngine = [{ id: "ABC-1-1" }];
    bar();
    expect(screen.queryByText(/Decided but not applied/)).toBeNull();
    cleanup();
    // one of them a person decided
    h.decided = ["ABC-1-1", "ABC-1-3"];
    bar();
    expect(screen.getByText(/Decided but not applied/)).toBeTruthy();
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

  it("calls a test job a test, not a run of the ticket", () => {
    h.runs = { writesEnabled: true, jobs: [job({ kind: "test", state: "failed", exitCode: 2, tail: "The deploy check is still running." }), job({ jobId: "k", key: "XYZ-9", kind: "test", state: "finished", exitCode: 0, tail: "" })] };
    show(<MasonRunPanel />);
    expect(screen.getByText("ABC-1: the test stopped with an error")).toBeTruthy();
    // the sentence of Mason as it is
    expect(screen.getByText("The deploy check is still running.")).toBeTruthy();
    expect(screen.getByText("XYZ-9: test finished")).toBeTruthy();
    expect(screen.queryByText(/run finished|run failed/)).toBeNull();
  });

  it("says in words how a finished run ended, and keeps other output as it is", () => {
    h.runs = { writesEnabled: true, jobs: [job({ state: "finished", exitCode: 0, tail: "ABC-1: stop_inbox" }), job({ jobId: "k", key: "XYZ-9", state: "finished", exitCode: 0, tail: "XYZ-9: wait" })] };
    show(<MasonRunPanel />);
    // expected: one sentence, the engine line only inside a closed fold
    expect(screen.getByText("Mason stopped and waits for your answer below.")).toBeTruthy();
    const fold = screen.getByText("ABC-1: stop_inbox").closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    // expected: an ending with no sure meaning stays as plain output
    expect(screen.getByText("XYZ-9: wait").closest("details")).toBeNull();
  });
});

const SHA = "a1b2c3d4e5f6a7b8c9d0a1b2c3d4e5f6a7b8c9d0";
const decision = (over: object = {}) => ({ child: "c1", sha: SHA, number: 12, url: "https://example.test/pr/12", recommend: "merge", why: "All checks are green.", ask: "", open: [], fixed: [], recheck: [], ...over });
const prBarUi = () => wrap(<MasonDecisionBar ticketKey="ABC-1" item={{ id: "ABC-1-5", kind: "pr_decision", title: "PR ready", choices: ["approve", "reject"] }} />);
const prBar = (d: object | null = decision()) => {
  h.open = [{ id: "ABC-1-5", kind: "pr_decision", child: "c1", title: "PR ready", createdAt: "x", files: [], choices: ["approve", "reject"], depth: "short", decision: d ?? undefined }];
  return render(prBarUi());
};
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const approval = (state: string, over: object = {}) => ({ state, by: ["anna"], ...over });
const sent = () => (h.pr.mutate as ReturnType<typeof vi.fn>).mock.calls.map((c) => c[0]);

describe("Mason's optional improvements", () => {
  const idea = (over: object = {}) => ({ problem: "A second click saves twice.", now: "Two clicks save two rows.", after: "The second click changes nothing.", ref: "src/a.ts:4", request: "Save only once.", ...over });
  const field = () => screen.getByLabelText("What must change?") as HTMLTextAreaElement;
  const uses = () => screen.getAllByRole("button", { name: "Use this request" }) as HTMLButtonElement[];

  it("puts both requests in one text, and sends only when the owner says so", () => {
    prBar(decision({ approval: approval("approved"), suggest: [idea(), idea({ problem: "Old rows stay.", request: "Delete old rows." })] }));
    fireEvent.click(uses()[0]!);
    // expected: the window for changes opens with the ready text, nothing is sent
    expect(field().value).toBe("Save only once.");
    expect(sent()).toEqual([]);
    fireEvent.click(uses()[0]!);
    // expected: the second one joins the first
    expect(field().value).toBe("Save only once. Delete old rows.");
    // expected: a used one cannot be added twice
    expect((screen.getAllByRole("button", { name: "In your request" }) as HTMLButtonElement[]).map((b) => b.disabled)).toEqual([true, true]);
    // expected: an improvement never closes Merge
    expect((screen.getByRole("button", { name: "Merge" }) as HTMLButtonElement).disabled).toBe(false);
    click("Send to Mason");
    expect(sent()).toEqual([{ action: "finish", child: "c1", sha: SHA, text: "Save only once. Delete old rows." }]);
  });

  it("keeps what the owner typed, and says when a request does not fit", () => {
    prBar(decision({ suggest: [idea()] }));
    click("Request changes");
    fireEvent.change(field(), { target: { value: "Rename the button." } });
    fireEvent.click(uses()[0]!);
    // expected: the own words stay in front
    expect(field().value).toBe("Rename the button. Save only once.");
    fireEvent.change(field(), { target: { value: "x".repeat(495) } });
    // expected: a text over the limit is not made, the page says why
    expect(uses()[0]!.disabled).toBe(true);
    expect(screen.getByText(/too long to add/)).toBeTruthy();
  });

  it("shows what colleagues wrote, and their request fills the field without sending", () => {
    const comment = (over: object = {}) => ({ by: "olena", say: "The retry has no limit.", verdict: "real", why: "The loop never stops.", request: "Stop after three tries.", url: "https://example.test/pr/12#c1", ...over });
    prBar(decision({ approval: approval("changes", { said: "Rename the label" }), comments: [comment(), comment({ by: "taras", say: "Why here?", verdict: "later", request: "", url: "javascript:alert(1)" }), comment({ by: "anna", say: "Shown above." })] }));
    const block = screen.getByRole("region", { name: "What colleagues wrote" });
    expect(block.textContent).toContain("olena: The retry has no limit.");
    expect(block.textContent).toContain("Mason agrees: The loop never stops.");
    // a verdict this page does not know is "not sure"
    expect(block.textContent).toContain("Mason is not sure:");
    // the words of the approver are at the top, not twice
    expect(block.textContent).not.toContain("Shown above.");
    // only a web address is a link
    expect(screen.getAllByRole("link", { name: "Open on GitHub" })).toHaveLength(1);
    fireEvent.click(uses()[0]!);
    expect(uses).toThrow();
    expect(field().value).toBe("Rename the label Stop after three tries.");
    expect(sent()).toEqual([]);
    cleanup();
    prBar();
    expect(screen.queryByText("What colleagues wrote")).toBeNull();
  });

  it("shows no block for an old engine or an empty list", () => {
    prBar(decision({ suggest: [] }));
    // expected: nothing to improve, nothing on the page
    expect(screen.queryByText(/Mason can improve/)).toBeNull();
    cleanup();
    prBar();
    expect(screen.queryByText(/Mason can improve/)).toBeNull();
  });
});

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
  it.each([
    ["needed", "Ready for review", "Send to review", true],
    ["waiting", "Waiting for review", null, true],
    ["changes", "Changes requested", "Request changes", true],
    ["approved", "Ready to merge", "Merge", false],
    // a state this page does not know never opens the merge
    ["later", "Ready for review", "Send to review", true],
  ])("%s: the status, one next step, and Merge only after the approval", (state, status, next, locked) => {
    const d = decision({ approval: approval(state) });
    prBar(d);
    expect(screen.getByText(status)).toBeInTheDocument();
    expect(prStep(d as never).primary).toBe(next && { "Send to review": "send-review", "Request changes": "finish", Merge: "merge" }[next]);
    const merge = screen.getByRole("button", { name: "Merge" }) as HTMLButtonElement;
    expect(merge.disabled).toBe(locked);
    // Mason's "merge" is not shown as advice before it is possible
    expect(screen.queryByText("Mason recommends: Merge") === null).toBe(locked);
    // sending again makes no sense once it was sent
    expect(screen.queryByRole("button", { name: "Send to review" }) !== null).toBe(next === "Send to review");
  });

  it("sends to review, then gives a text to copy for a colleague", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    prBar(decision({ approval: approval("needed") }));
    click("Send to review");
    expect(sent()).toEqual([{ action: "send-review", child: "c1", sha: SHA }]);
    // no text before Mason took it
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => (h.pr.mutate as ReturnType<typeof vi.fn>).mock.calls[0]![1].onSuccess());
    const text = "Hi! Please review PR #12 (ABC-1): https://example.test/pr/12";
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(text);
    click("Copy");
    expect(await screen.findByRole("button", { name: "Copied" })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(text);
    vi.unstubAllGlobals();
  });

  it("while it waits, one click copies the review request; a blocked clipboard opens the text", async () => {
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error("blocked"));
    vi.stubGlobal("navigator", { clipboard: { writeText } });
    prBar(decision({ approval: approval("waiting") }));
    click("Copy review request");
    // expected: copied at once, said in a message, no window
    await vi.waitFor(() => expect(h.success).toHaveBeenCalledWith("Review request copied. Paste it in Teams."));
    expect(writeText).toHaveBeenCalledWith("Hi! Please review PR #12 (ABC-1): https://example.test/pr/12");
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Copy review request");
    // expected: the text can still be taken by hand
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it("a colleague asks for changes: his words are shown and fill the field", () => {
    prBar(decision({ approval: approval("changes", { said: "Rename the label" }) }));
    expect(screen.getAllByText("anna asks for changes").length).toBeGreaterThan(0);
    click("Request changes");
    expect((screen.getByLabelText("What must change?") as HTMLTextAreaElement).value).toBe("Rename the label");
    click("Send to Mason");
    expect(sent()).toEqual([{ action: "finish", child: "c1", sha: SHA, text: "Rename the label" }]);
  });

  it("Mason wants more work: that is the next step, also after the approval", () => {
    const d = decision({ recommend: "finish", why: "One small gap.", ask: "Add the missing test", approval: approval("approved") });
    prBar(d);
    expect(prStep(d as never).primary).toBe("finish");
    expect(screen.getByText("Mason recommends: Request changes")).toBeInTheDocument();
    // one translation of the whole advice, with what Mason would ask for
    expect([...translated]).toContain("Mason recommends: Request changes\nOne small gap.\nMason would do: Add the missing test");
    click("Request changes");
    expect((screen.getByLabelText("What must change?") as HTMLTextAreaElement).value).toBe("Add the missing test");
    // a question that has its answer is no next step any more
    expect(prStep(decision({ recommend: "recheck", recheck: [{ question: "q", answer: "a", refs: [] }], approval: approval("needed") }) as never).primary).toBe("send-review");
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

  it("Merge opens a window with the PR, the commit and who approved; only Yes merges", () => {
    prBar(decision({ approval: approval("approved") }));
    click("Merge");
    const dialog = screen.getByRole("dialog");
    expect(dialog.textContent).toContain("Are you sure you want to merge PR #12?");
    expect(dialog.textContent).toContain("a1b2c3d4");
    expect(dialog.textContent).toContain("Approved by anna");
    // the focus is in the window and not on a button: a held Enter must not merge
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement?.tagName).toBe("DIV");
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    expect(screen.queryByRole("dialog")).toBeNull();
    click("Merge");
    click("Cancel");
    expect(sent()).toEqual([]);
    click("Merge");
    click("Yes, merge");
    expect(sent()).toEqual([{ action: "merge", child: "c1", sha: SHA, acceptRisk: false }]);
  });

  it("merge with an open risk shows it in the window and sends accept-risk only after Yes", () => {
    prBar(decision({ open: ["Race in the cache"] }));
    click("Merge");
    expect(screen.getByRole("dialog").textContent).toContain("Race in the cache");
    expect(h.pr.mutate).not.toHaveBeenCalled();
    click("Yes, merge and accept the risk");
    expect(sent()).toEqual([{ action: "merge", child: "c1", sha: SHA, acceptRisk: true }]);
  });

  it("new risks or a lost approval close an open merge window", () => {
    const view = prBar(decision({ approval: approval("approved") }));
    for (const next of [{ open: ["Race in the cache"], approval: approval("approved") }, { approval: approval("changes") }]) {
      h.open = [{ ...h.open[0], decision: decision({ approval: approval("approved") }) }];
      view.rerender(prBarUi());
      click("Merge");
      h.open = [{ ...h.open[0], decision: decision(next) }];
      view.rerender(prBarUi());
      // expected: he confirmed something else, so nothing is sent
      expect(screen.queryByRole("dialog")).toBeNull();
    }
    expect(sent()).toEqual([]);
  });

  it("asks Mason, and sends one trimmed line for changes", () => {
    prBar(decision({ recommend: "recheck", ask: "Is the cache safe?" }));
    const ask = () => screen.getAllByRole("button", { name: "Ask Mason" });
    fireEvent.click(ask()[0]!);
    expect((screen.getByLabelText("Your question about this PR") as HTMLTextAreaElement).value).toBe("Is the cache safe?");
    fireEvent.click(ask()[1]!);
    expect(sent()).toEqual([{ action: "recheck", child: "c1", sha: SHA, text: "Is the cache safe?" }]);
    click("Request changes");
    const finish = screen.getByLabelText("What must change?") as HTMLTextAreaElement;
    // expected: empty, cannot be sent, and at most 500 characters
    expect(finish.value).toBe("");
    expect(screen.getByRole("button", { name: "Send to Mason" })).toBeDisabled();
    expect(finish.maxLength).toBe(500);
    fireEvent.change(finish, { target: { value: "  Add\na test  " } });
    click("Send to Mason");
    expect(sent()[1]).toEqual({ action: "finish", child: "c1", sha: SHA, text: "Add a test" });
  });

  it("does not send a text that begins with a dash", () => {
    prBar(decision({ recommend: "finish", ask: "--accept-risk" }));
    click("Request changes");
    // expected: the button is off and a hint says why
    expect(screen.getByRole("button", { name: "Send to Mason" })).toBeDisabled();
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
    for (const button of screen.getAllByRole("button")) expect(button).toBeDisabled();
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
