import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import inbox from "../../../../../../messages/en/masonInbox.json";
import common from "../../../../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown>, save: vi.fn() }));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/mason", () => ({ useMasonWritesSwitch: () => h.save, useMasonInbox: () => h.q, useMasonRuns: () => ({ data: { writesEnabled: false, jobs: [] } }) }));
vi.mock("@/components/mason-decision", async () => ({ MasonDecisionBar: () => null, MasonRunPanel: () => null, useMasonLabel: (await import("@/components/mason-decision/useMasonLabel")).useMasonLabel, ItemText: (await import("@/components/mason-decision/ItemText")).ItemText }));

import { MasonInboxView } from "./MasonInboxView";

vi.mock("@/components/translate", () => ({ Translate: () => null }));

const ITEMS: MasonInboxItem[] = [
  {
    id: "i2", ticket: "ABC-1", kind: "question", title: "<img src=x onerror=alert(1)>",
    createdAt: "2026-12-19T10:00:00Z", files: ["src/a.ts"], choices: ["Yes", "No"], depth: "deep",
  },
  {
    id: "i1", ticket: "XYZ-9", kind: "park", title: "Second item",
    createdAt: "2026-12-18T10:00:00Z", files: [], choices: [], depth: "short",
  },
];

const base = { isLoading: false, isError: false, isFetching: false, dataUpdatedAt: 0, refresh: vi.fn() };

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonInbox: inbox, masonCommon: common }}>
      <MasonInboxView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  h.q = { ...base, data: { items: ITEMS } };
});
afterEach(cleanup);

describe("MasonInboxView", () => {
  it("renders items in the given order as plain text with a ticket link and no write buttons", () => {
    setup();
    const list = screen.getByRole("list", { name: "Open decisions" });
    const rows = within(list).getAllByRole("listitem").filter((li) => li.parentElement === list);
    // order is kept from the server
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(rows[1]).toHaveTextContent("Second item");
    // untrusted title is text, not an element
    expect(list.querySelector("img")).toBeNull();
    expect(within(rows[0]!).getByRole("link", { name: "ABC-1" })).toHaveAttribute("href", "/mason/tickets/ABC-1");
    expect(rows[0]).toHaveTextContent("question");
    expect(rows[0]).toHaveTextContent("src/a.ts");
    // the exact time stays in the time element, the text is the local time
    expect(rows[0]!.querySelector("time")).toHaveAttribute("dateTime", "2026-12-19T10:00:00Z");
    // the decision buttons live in MasonDecisionBar, with their own test
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Refresh"]);
  });

  it("turns the buttons on with the switch", () => {
    setup();
    fireEvent.click(screen.getByRole("switch", { name: "Allow buttons here (approve, reject, merge, add, archive, start over, test)" }));
    // expected: the switch asks for "on"
    expect(h.save).toHaveBeenCalledWith(true);
  });

  it("says in plain words what Mason wants, and shows an unknown kind as it is", () => {
    h.q = { ...base, data: { items: [{ ...ITEMS[0]!, kind: "stage_failed" }, { ...ITEMS[1]!, kind: "new_kind" }] } };
    setup();
    // expected: a known kind has its own sentence, a new one only loses the underscore
    expect(screen.getByText("A step failed")).toBeInTheDocument();
    expect(screen.getByText("new kind")).toBeInTheDocument();
  });

  it("shows the empty state", () => {
    h.q = { ...base, data: { items: [] } };
    setup();
    expect(screen.getByText("No open decisions")).toBeInTheDocument();
    expect(screen.queryByRole("list", { name: "Open decisions" })).toBeNull();
  });

  it("shows MasonErrorState on error", () => {
    h.q = { ...base, data: undefined, isError: true, error: new Error("x") };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
  });

  it("hides loaded items when a background poll fails (AC-14)", () => {
    h.q = { ...base, data: { items: ITEMS }, isError: true, error: new Error("x") };
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Something went wrong");
    expect(screen.queryByRole("list", { name: "Open decisions" })).toBeNull();
    expect(screen.queryByText("Second item")).toBeNull();
  });

  it("encodes the ticket key in the link href", () => {
    h.q = { ...base, data: { items: [{ ...ITEMS[0]!, ticket: "A/B C?1" }] } };
    setup();
    expect(screen.getByRole("link", { name: "A/B C?1" })).toHaveAttribute("href", "/mason/tickets/A%2FB%20C%3F1");
  });
});
