import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { EvalCompareSkill } from "@devdigest/shared/contracts/eval-pipeline.js";
import messages from "../../../../../messages/en/eval.json";
import { SkillLiftSection } from "./SkillLiftSection";

afterEach(cleanup);

const lift = (recall: number, precision = 0, grounding = 0) => ({
  recall,
  precision,
  grounding_pass_rate: grounding,
  cases_passed: 3,
});

function skill(over: Partial<EvalCompareSkill> = {}): EvalCompareSkill {
  return {
    base_lift: lift(0.1),
    head_lift: lift(0.225),
    lift_deltas: { recall: 0.125, precision: -0.02, grounding_pass_rate: 0 },
    effect_changes: [],
    host_differs: false,
    ...over,
  };
}

function ui(sk: EvalCompareSkill) {
  render(
    <NextIntlClientProvider locale="en" messages={{ eval: messages }}>
      <SkillLiftSection skill={sk} />
    </NextIntlClientProvider>,
  );
}

describe("SkillLiftSection", () => {
  it("lift deltas signed", () => {
    ui(skill());
    const recall = within(screen.getByTestId("skill-lift-recall"));
    // base -> head lift and the change all carry an explicit sign
    expect(recall.getByLabelText(messages.compare.skill.baseLift)).toHaveTextContent("+10.0 pts");
    expect(recall.getByLabelText(messages.compare.skill.headLift)).toHaveTextContent("+22.5 pts");
    expect(recall.getByLabelText(messages.compare.skill.delta)).toHaveTextContent("+12.5 pts");
    const precision = within(screen.getByTestId("skill-lift-precision"));
    expect(precision.getByLabelText(messages.compare.skill.delta)).toHaveTextContent("-2.0 pts");
  });

  it("helped -> hurt", () => {
    ui(skill({ effect_changes: [{ case_id: "c1", case_name: "stripe-key", base: "helped", head: "hurt" }] }));
    expect(screen.getByText("stripe-key: Helped → Hurt")).toBeInTheDocument();
  });

  it("host warning", () => {
    ui(skill({ host_differs: true }));
    expect(screen.getByRole("alert")).toHaveTextContent(messages.compare.skill.hostDiffers);
  });

  it("no host warning when the host is the same", () => {
    ui(skill());
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("single-arm side -", () => {
    ui(skill({ base_lift: null, effect_changes: [{ case_id: "c1", case_name: "k", base: "single_arm", head: "helped" }] }));
    const recall = within(screen.getByTestId("skill-lift-recall"));
    expect(recall.getByLabelText(messages.compare.skill.baseLift)).toHaveTextContent(/^-$/);
    expect(screen.getByText(messages.compare.skill.olderSingleArm)).toBeInTheDocument();
    expect(screen.getByText(/k: Single arm → Helped/)).toBeInTheDocument();
  });
});
