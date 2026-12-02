import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Convention } from "@devdigest/shared/contracts/conventions";
import messages from "../../../../../../../../../messages/en/conventions.json";
import { ConventionCard } from "./ConventionCard";

afterEach(cleanup);

const CONV: Convention = {
  id: "c1",
  rule: "Route handlers validate input with zod schemas",
  category: "validation",
  evidence_path: "server/src/modules/skills/routes.ts",
  evidence_snippet: "const body = SkillCreate.parse(req.body);",
  evidence_line_start: 12,
  evidence_line_end: 18,
  confidence: 0.87,
  accepted: false,
  status: "pending",
  updated_at: "2026-12-01T10:00:00Z",
};

function setup(c: Partial<Convention> = {}, repo: string | null = "acme/web") {
  const onPatch = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ConventionCard convention={{ ...CONV, ...c }} repoFullName={repo} branch="main" onPatch={onPatch} />
    </NextIntlClientProvider>,
  );
  return onPatch;
}

describe("ConventionCard", () => {
  it("renders rule, category, evidence, snippet and confidence", () => {
    setup();
    expect(screen.getByText(CONV.rule)).toBeInTheDocument();
    expect(screen.getByText("validation")).toBeInTheDocument();
    expect(screen.getByText(CONV.evidence_snippet)).toBeInTheDocument();
    expect(screen.getByText("87% confidence")).toBeInTheDocument();
  });

  it("links the evidence to the GitHub blob on the default branch with the line range", () => {
    setup();
    const link = screen.getByRole("link", { name: "server/src/modules/skills/routes.ts:12–18" });
    expect(link).toHaveAttribute(
      "href",
      "https://github.com/acme/web/blob/main/server/src/modules/skills/routes.ts#L12-L18",
    );
    expect(link).toHaveAttribute("target", "_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
  });

  it("shows the evidence path as text when the repo is unknown", () => {
    setup({}, null);
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("server/src/modules/skills/routes.ts:12–18")).toBeInTheDocument();
  });

  it("Accept / Reject send the status patch", () => {
    const onPatch = setup();
    fireEvent.click(screen.getByRole("button", { name: "Accept" }));
    expect(onPatch).toHaveBeenLastCalledWith({ status: "accepted" });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(onPatch).toHaveBeenLastCalledWith({ status: "rejected" });
  });

  it("accepted card: Accept keeps its name, is pressed, and an Accepted badge shows; clicking returns to pending", () => {
    const onPatch = setup({ status: "accepted", accepted: true });
    const btn = screen.getByRole("button", { name: "Accept" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Accepted")).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onPatch).toHaveBeenCalledWith({ status: "pending" });
  });

  it("rejected card: Reject is pressed with a Rejected badge; clicking returns to pending", () => {
    const onPatch = setup({ status: "rejected" });
    const btn = screen.getByRole("button", { name: "Reject" });
    expect(btn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Rejected")).toBeInTheDocument();
    fireEvent.click(btn);
    expect(onPatch).toHaveBeenCalledWith({ status: "pending" });
  });

  it("the card is named by its rule (aria-labelledby) and the evidence is a labelled group", () => {
    setup({});
    expect(screen.getByRole("article")).toHaveAccessibleName(/./);
    expect(screen.getByRole("group", { name: "Evidence" })).toBeInTheDocument();
  });

  it("Edit → inline textarea → Save patches only the trimmed rule", () => {
    const onPatch = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    const box = screen.getByLabelText("Rule text");
    const save = screen.getByRole("button", { name: "Save" });
    expect(save).toBeDisabled(); // unchanged
    fireEvent.change(box, { target: { value: "  Handlers parse bodies with zod  " } });
    fireEvent.click(save);
    expect(onPatch).toHaveBeenCalledWith({ rule: "Handlers parse bodies with zod" });
    expect(screen.queryByLabelText("Rule text")).toBeNull();
  });

  it("Cancel discards the edit without a patch", () => {
    const onPatch = setup();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByLabelText("Rule text"), { target: { value: "Something else entirely" } });
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onPatch).not.toHaveBeenCalled();
    expect(screen.getByText(CONV.rule)).toBeInTheDocument();
  });
});
