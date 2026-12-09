import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/agents.json";

vi.mock("@/components/eval-cases-panel", () => ({
  EvalCasesPanel: (p: { owner: { kind: string; id: string } }) => (
    <div data-testid="panel">{`${p.owner.kind}:${p.owner.id}`}</div>
  ),
}));

import { EvalsTab } from "./EvalsTab";

afterEach(cleanup);

const AGENT = { id: "ag1", name: "Sec" } as Agent;

describe("EvalsTab", () => {
  it("panel + link render", () => {
    render(
      <NextIntlClientProvider locale="en" messages={{ agents: messages }}>
        <EvalsTab agent={AGENT} />
      </NextIntlClientProvider>,
    );
    expect(screen.getByTestId("panel").textContent).toBe("agent:ag1");
    expect(screen.getByText("View full dashboard").closest("a")?.getAttribute("href")).toBe("/evals/agents/ag1");
  });
});
