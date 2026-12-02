import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile } from "@devdigest/shared";
import prReview from "../../../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../../../messages/en/shell.json";
import { SmartDiffGroup } from "./SmartDiffGroup";

afterEach(cleanup);

const FILES = [
  { path: "a.ts", additions: 1, deletions: 0, patch: "@@ -1 +1 @@\n+x", status: "modified" },
] as unknown as PrFile[];

function renderGroup(findingFiles: number, reviewed = true) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ prReview, shell }}>
      <SmartDiffGroup role="core" files={FILES} findingFiles={findingFiles} collapsed={false} reviewed={reviewed} />
    </NextIntlClientProvider>,
  );
}

describe("SmartDiffGroup header", () => {
  it("shows label, file count and the findings counter only when above 0", () => {
    renderGroup(2);
    const header = screen.getByTestId("smart-diff-group-header");
    // protects: role label and file count are shown in the header
    expect(within(header).getByText("Core")).toBeInTheDocument();
    expect(within(header).getByText("1 files")).toBeInTheDocument();
    // protects: counter shows the number of files with findings
    expect(within(header).getByTitle("2 files with findings")).toHaveTextContent("2");
    cleanup();

    renderGroup(0);
    // protects: no "0" counter clutter on groups without findings
    expect(screen.queryByTitle(/files with findings/)).not.toBeInTheDocument();
    cleanup();

    renderGroup(3, false);
    // protects: before any review exists the counter stays hidden (hint is shown by DiffTab instead)
    expect(screen.queryByTitle(/files with findings/)).not.toBeInTheDocument();
  });

  it("keeps the header sticky", () => {
    renderGroup(0);
    // protects: P3 sticky group header while scrolling long groups
    expect(screen.getByTestId("smart-diff-group-header")).toHaveStyle({ position: "sticky" });
  });
});
