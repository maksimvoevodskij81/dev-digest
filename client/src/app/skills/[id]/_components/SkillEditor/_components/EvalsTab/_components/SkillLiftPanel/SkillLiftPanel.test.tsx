import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import evalMessages from "../../../../../../../../../../messages/en/eval.json";

let history: unknown[] = [];
vi.mock("@/lib/hooks", () => ({ useEvalOverview: () => ({ data: { history } }) }));

import { SkillLiftPanel } from "./SkillLiftPanel";

const m = (over = {}) => ({ recall: 0.5, precision: 0.5, grounding_pass_rate: 1, invalid_citations: 0, citations_total: 0, tp: 0, fp: 0, missed: 0, unlabeled: 0, cases_passed: 1, cases_total: 2, ...over });
const pairing = (o: Record<string, unknown> = {}) => ({
  paired_cases: 8,
  excluded_cases: 2,
  with: m({ recall: 0.75 }),
  without: m({ recall: 0.625 }),
  lift: { recall: 0.125, precision: 0, grounding_pass_rate: null, cases_passed: 1 },
  effects: { helped: 3, hurt: 1, no_effect_pass: 2, no_effect_fail: 1, error: 1 },
  cost: { with_usd: 0.02, without_usd: 0.01, extra_per_case_usd: 0.0012 },
  ...o,
});
const run = (o: Record<string, unknown> = {}) => ({ status: "done", scope: "full", owner_kind: "skill", arms: 2, pairing: pairing(), ...o });

function setup() {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: evalMessages }}>
      <SkillLiftPanel skillId="s1" />
    </NextIntlClientProvider>,
  );
}
afterEach(() => cleanup());

describe("SkillLiftPanel", () => {
  it("tiles +12.5 pts", () => {
    history = [run()];
    setup();
    const tile = screen.getByTestId("lift-tile-recall");
    expect(within(tile).getByText(/\+12\.5 pts/)).toBeTruthy();
    expect(within(tile).getByText(/With skill: 75%/)).toBeTruthy();
    expect(within(tile).getByText(/Without skill: 63%/)).toBeTruthy();
  });
  it("counts", () => {
    history = [run()];
    setup();
    expect(screen.getByText("Helped: 3")).toBeTruthy();
    expect(screen.getByText("Hurt: 1")).toBeTruthy();
    expect(screen.getByText("Error: 1")).toBeTruthy();
    expect(screen.getByText(/Extra cost per case: \$0\.0012/)).toBeTruthy();
  });
  it("zero lift text", () => {
    const flat = pairing({ lift: { recall: 0, precision: null, grounding_pass_rate: 0, cases_passed: 0 }, effects: { helped: 0, hurt: 0, no_effect_pass: 4, no_effect_fail: 4, error: 0 } });
    history = [run({ pairing: flat })];
    setup();
    expect(screen.getByText("The skill changed no case outcome on this case set")).toBeTruthy();
  });
  it("excluded line", () => {
    history = [run()];
    setup();
    expect(screen.getByText("8 paired cases, 2 excluded")).toBeTruthy();
  });
  it("newer subset run does not replace the full paired tiles", () => {
    history = [run({ scope: "subset", pairing: pairing({ lift: { recall: -0.5, precision: 0, grounding_pass_rate: 0, cases_passed: 0 } }) }), run()];
    setup();
    expect(within(screen.getByTestId("lift-tile-recall")).getByText(/\+12\.5 pts/)).toBeTruthy();
  });
  it("single arm text", () => {
    history = [run({ arms: 1, pairing: null })];
    setup();
    expect(screen.getByText("Single arm")).toBeTruthy();
  });
  it("no runs", () => {
    history = [];
    setup();
    expect(screen.getByText("No lift data")).toBeTruthy();
  });
});
