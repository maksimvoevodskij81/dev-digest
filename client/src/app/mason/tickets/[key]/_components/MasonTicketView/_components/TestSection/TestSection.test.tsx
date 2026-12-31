import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonTest } from "@devdigest/shared/contracts/mason";
import masonTicket from "../../../../../../../../../messages/en/masonTicket.json";
import masonCommon from "../../../../../../../../../messages/en/masonCommon.json";
import { TestSection } from "./TestSection";

const h = vi.hoisted(() => ({
  runs: {} as { writesEnabled: boolean; jobs: object[] },
  send: { mutate: vi.fn(), isPending: false, isError: false, error: null as Error | null },
}));

vi.mock("@/lib/hooks/mason", () => ({ useMasonRuns: () => ({ data: h.runs }), useTestMason: () => h.send }));
vi.mock("@/components/translate", () => ({ Translate: ({ text }: { text: string }) => <div data-translate={text} /> }));
vi.mock("@/components/mason-decision", () => ({ MasonButtonsOffNote: () => <div>buttons are off</div> }));

const child = { id: "c1", repo: "acme/demo-api", title: "Add tag links", status: "merged", pr: 4, dependsOn: [] };
const step = { request: "PUT /tag-links", body: '{"tagId":7}', expected: "200", status: 500, ms: 41, answer: '{"error":"boom"}', ok: false };
const last: NonNullable<MasonTest["last"]> = {
  at: "2026-12-30T10:00:00Z",
  sha: "a".repeat(40),
  verdict: "fail",
  question: "Which tag may be linked?",
  costUsd: 0.2,
  cases: [
    { title: "A valid link is saved", control: true, verdict: "pass", steps: [] },
    { title: "A link saves twice", ac: "AC-1", control: false, verdict: "fail", steps: [step] },
    { title: "Old links are removed", control: false, verdict: "not_run", why: "The request breaks a rule.", steps: [] },
  ],
  cannotTest: [{ ac: "AC-2", why: "It needs a browser." }],
};

const show = (test: MasonTest, over: object = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ masonTicket, masonCommon }}>
      <TestSection ticketKey="ABC-1" child={child} test={test} named={false} working={false} offNote {...over} />
    </NextIntlClientProvider>,
  );
const button = (name = "Test on TST") => screen.getByRole("button", { name }) as HTMLButtonElement;
const field = () => screen.getByLabelText("What to check (optional)");

beforeEach(() => {
  h.runs = { writesEnabled: true, jobs: [] };
  h.send = { mutate: vi.fn(), isPending: false, isError: false, error: null };
});
afterEach(cleanup);

describe("TestSection", () => {
  it("first test: says where requests go and sends the note as one line", () => {
    show({ available: true });
    expect(screen.getByText("Mason tests on the test environment with a test account. It saves data only in the test company. PROD is never used.")).toBeTruthy();
    expect(screen.queryByRole("list", { name: "Checks" })).toBeNull();
    fireEvent.click(button());
    expect(h.send.mutate).toHaveBeenLastCalledWith({ child: "c1" });
    fireEvent.change(field(), { target: { value: "  the second\nclick " } });
    fireEvent.click(button());
    expect(h.send.mutate).toHaveBeenLastCalledWith({ child: "c1", note: "the second click" });
    // a note that could be read as a flag is not sent
    fireEvent.change(field(), { target: { value: "--dry-run" } });
    expect(button().disabled).toBe(true);
    expect(screen.getByText("Start with a word, not with a dash.")).toBeTruthy();
  });

  it("not available: shows why and no button", () => {
    show({ available: false, why: "The PR is not merged yet." });
    expect(screen.getByText("The PR is not merged yet.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("shows no button while the buttons are off, and says why", () => {
    h.runs = { writesEnabled: false, jobs: [] };
    show({ available: true });
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText("buttons are off")).toBeTruthy();
  });

  it("shows the running state on the tested child only, and blocks the button for any job", () => {
    const job = { key: "ABC-1", state: "running", kind: "test", child: "c1" };
    h.runs = { writesEnabled: true, jobs: [job] };
    show({ available: true });
    expect(screen.getByRole("status").textContent).toBe("Mason is testing. This can take a few minutes.");
    expect(button().disabled).toBe(true);
    cleanup();
    h.runs = { writesEnabled: true, jobs: [{ ...job, child: "c2" }] };
    show({ available: true });
    expect(screen.queryByRole("status")).toBeNull();
    expect(button().disabled).toBe(true);
  });

  it("shows each result with a word, the folded requests, what was not checked and the question", () => {
    show({ available: true, last });
    expect(button("Test again").disabled).toBe(false);
    expect(screen.getByText("1 of 3 checks passed")).toBeTruthy();
    const rows = within(screen.getByRole("list", { name: "Checks" })).getAllByRole("listitem").filter((li) => li.querySelector("strong"));
    expect(rows.map((li) => li.querySelector("strong")!.textContent)).toEqual(["Passed", "Failed", "Not run"]);
    const fold = screen.getByText("PUT /tag-links").closest("details") as HTMLDetailsElement;
    expect(fold.open).toBe(false);
    expect(fold.textContent).toContain('Sent: {"tagId":7}');
    expect(fold.textContent).toContain("Expected: 200");
    expect(fold.textContent).toContain("Came back: 500 · 41 ms");
    expect(fold.textContent).toContain('{"error":"boom"}');
    expect(screen.getByText("The request breaks a rule.")).toBeTruthy();
    expect(screen.getByText("Not checked")).toBeTruthy();
    expect(screen.getByText("AC-2: It needs a browser.")).toBeTruthy();
    // the question stands above the field
    const question = screen.getByText(/Mason asks: Which tag may be linked\?/);
    expect(question.compareDocumentPosition(field()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  const withShot = (screenshot: string) => ({ available: true, last: { ...last, cases: [{ ...last.cases[0]!, screenshot }] } });

  it("links the screenshot of a case, with the test time in the address", () => {
    show(withShot("case-1.png"));
    const img = screen.getByRole("img", { name: "Screenshot: A valid link is saved" });
    const url = "http://localhost:3001/mason/tickets/ABC-1/test-shots/c1/case-1.png?at=2026-12-30T10%3A00%3A00Z";
    // the thumbnail and the full picture have the same address
    expect(img.getAttribute("src")).toBe(url);
    const link = img.closest("a")!;
    expect(link.getAttribute("href")).toBe(url);
    // the full picture opens in a new tab without a referrer
    expect([link.target, link.rel]).toEqual(["_blank", "noreferrer"]);
    fireEvent.error(img);
    // a picture that does not load becomes a short text
    expect(screen.getByText("The screenshot could not be loaded.")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });

  it("shows no picture for a strange file name", () => {
    show(withShot("../../secret.png"));
    // the page builds no address from a name it does not know
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.queryByText("The screenshot could not be loaded.")).toBeNull();
  });

  it("lists the changing requests, open when the lock stopped one", () => {
    const writes = [
      { request: "POST /tag-links", body: '{"tagId":8}', allowed: true },
      { request: "DELETE /tags/1", allowed: false, why: "Not in the test company." },
    ];
    show({ available: true, last: { ...last, writes } });
    const fold = screen.getByText("Changes on the test environment: 1 saved, 1 stopped").closest("details")!;
    // a stopped request must be seen without a click
    expect(fold.open).toBe(true);
    const rows = within(fold).getAllByRole("listitem").map((li) => li.textContent);
    // each row says in words what happened, with body and reason
    expect(rows).toEqual(['SavedPOST /tag-linksSent: {"tagId":8}', "Stopped by the lockDELETE /tags/1Not in the test company."]);
    // the reason can be translated too
    expect([...document.querySelectorAll("[data-translate]")].at(-1)!.getAttribute("data-translate")).toContain("Not in the test company.");
    cleanup();
    show({ available: true, last: { ...last, writes: writes.slice(0, 1) } });
    // nothing stopped: folded
    expect(screen.getByText("Changes on the test environment: 1 saved, 0 stopped").closest("details")!.open).toBe(false);
  });

  it.each([undefined, []])("shows no changes block when writes is %j", (writes) => {
    show({ available: true, last: { ...last, writes } });
    // no requests, no block
    expect(screen.queryByText(/Changes on the test environment/)).toBeNull();
  });

  it("shows a refused start", () => {
    h.send = { mutate: vi.fn(), isPending: false, isError: true, error: new Error("The Mason buttons are turned off") };
    show({ available: true });
    expect(screen.getByRole("alert").textContent).toBe("Not done: The Mason buttons are turned off");
  });
});
