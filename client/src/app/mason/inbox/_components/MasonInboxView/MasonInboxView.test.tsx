import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { MasonInboxItem } from "@devdigest/shared/contracts/mason";
import inbox from "../../../../../../messages/en/masonInbox.json";
import common from "../../../../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ q: {} as Record<string, unknown> }));

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}));
vi.mock("@/lib/hooks/mason", () => ({ useMasonInbox: () => h.q }));

import { MasonInboxView } from "./MasonInboxView";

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
    expect(rows[0]).toHaveTextContent("Yes");
    expect(rows[0]).toHaveTextContent("Deep");
    expect(rows[0]).toHaveTextContent("2026-12-19T10:00:00Z");
    // read only: only the refresh button exists
    const names = screen.getAllByRole("button").map((b) => b.textContent);
    expect(names).toEqual(["Refresh"]);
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
