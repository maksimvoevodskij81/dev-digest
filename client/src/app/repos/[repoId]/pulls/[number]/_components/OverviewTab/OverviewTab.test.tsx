import React from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";

vi.mock("./_components/PrBriefCard", () => ({ PrBriefCard: () => <div data-testid="card">brief</div> }));
vi.mock("./_components/IntentCard", () => ({ IntentCard: () => <div data-testid="card">intent</div> }));
vi.mock("./_components/BlastCard", () => ({ BlastCard: () => <div data-testid="card">blast</div> }));

import { OverviewTab } from "./OverviewTab";

describe("OverviewTab", () => {
  it("orders brief, intent, blast", () => {
    render(
      <OverviewTab
        prBody={null}
        prId="p1"
        brief={{} as never}
        latestReview={null}
        diffPaths={[]}
        onOpenFile={() => {}}
      />,
    );
    expect(screen.getAllByTestId("card").map((n) => n.textContent)).toEqual(["brief", "intent", "blast"]);
  });
});
