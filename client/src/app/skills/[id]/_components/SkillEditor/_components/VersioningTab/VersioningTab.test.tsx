import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import type { SkillVersion } from "@devdigest/shared/contracts/skills";
import messages from "../../../../../../../../messages/en/skills.json";
import { ToastProvider } from "../../../../../../../lib/toast";

const restoreMutate = vi.fn();
const VERSIONS: SkillVersion[] = [
  { version: 3, body: "# Rule\nkeep\nnew line", created_at: "2026-12-01T10:00:00Z", current: true },
  { version: 2, body: "# Rule\nkeep\nold line", created_at: "2026-11-30T10:00:00Z", current: false },
  { version: 1, body: "# Rule", created_at: "2026-11-29T10:00:00Z", current: false },
];

vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useSkillVersions: () => ({ data: VERSIONS, isLoading: false, isError: false, refetch: vi.fn() }),
  useRestoreSkill: () => ({ mutate: restoreMutate, isPending: false }),
}));

import { VersioningTab } from "./VersioningTab";

afterEach(() => {
  cleanup();
  restoreMutate.mockReset();
});

const SKILL: Skill = {
  id: "sk1",
  name: "secret-leakage-gate",
  description: "",
  type: "security",
  source: "manual",
  body: "# Rule\nkeep\nnew line",
  enabled: true,
  version: 3,
};

function renderTab() {
  return render(
    <NextIntlClientProvider locale="en" timeZone="UTC" messages={{ skills: messages }}>
      <ToastProvider>
        <VersioningTab skill={SKILL} />
      </ToastProvider>
    </NextIntlClientProvider>,
  );
}

describe("VersioningTab", () => {
  it("lists versions newest first with a Current badge only on the current one", () => {
    renderTab();
    const rows = screen.getAllByTestId(/^version-row-/);
    expect(rows.map((r) => r.dataset.testid)).toEqual(["version-row-3", "version-row-2", "version-row-1"]);
    expect(within(rows[0]!).getByText("Current")).toBeInTheDocument();
    expect(within(rows[0]!).queryByText("Diff")).toBeNull();
    expect(within(rows[1]!).getByText("Diff")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Restore")).toBeInTheDocument();
  });

  it("opens a line diff of an older version against the current body", () => {
    renderTab();
    fireEvent.click(within(screen.getByTestId("version-row-2")).getByText("Diff"));
    expect(screen.getByText("v2 → v3")).toBeInTheDocument();
    const diff = screen.getByTestId("skill-diff");
    expect(diff.querySelector('[data-kind="del"]')).toHaveTextContent("old line");
    expect(diff.querySelector('[data-kind="add"]')).toHaveTextContent("new line");
  });

  it("asks for confirmation before restoring, then restores that version", () => {
    renderTab();
    fireEvent.click(within(screen.getByTestId("version-row-1")).getByText("Restore"));
    expect(screen.getByText("Restore v1?")).toBeInTheDocument();
    expect(restoreMutate).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Restore" }));
    expect(restoreMutate).toHaveBeenCalledWith({ id: "sk1", version: 1 }, expect.any(Object));
  });

  it("cancelling the restore closes the dialog without a request", () => {
    renderTab();
    fireEvent.click(within(screen.getByTestId("version-row-2")).getByText("Restore"));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Restore v2?")).toBeNull();
    expect(restoreMutate).not.toHaveBeenCalled();
  });
});
