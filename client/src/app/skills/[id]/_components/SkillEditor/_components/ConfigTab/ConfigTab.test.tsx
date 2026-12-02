import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Skill } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/skills.json";

const updateMutate = vi.fn();
vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useUpdateSkill: () => ({ mutate: updateMutate, isPending: false }),
}));
vi.mock("../../../../../../../lib/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));

import { ConfigTab } from "./ConfigTab";

afterEach(() => {
  cleanup();
  updateMutate.mockReset();
});

const SKILL: Skill = {
  id: "sk1",
  name: "secret-leakage-gate",
  description: "Use on every diff",
  type: "security",
  source: "manual",
  body: "# Secret leakage gate\n- rule",
  enabled: true,
  version: 3,
  evidence_files: null,
};

function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <ConfigTab skill={SKILL} />
    </NextIntlClientProvider>,
  );
}

const saveButton = () => screen.getByRole("button", { name: messages.config.save });

describe("skills ConfigTab", () => {
  it("starts clean: Save disabled, 'No changes'", () => {
    renderTab();
    expect(saveButton()).toBeDisabled();
    expect(screen.getByText(messages.config.noChanges)).toBeInTheDocument();
  });

  it("metadata-only edit saves just that field and does not announce a new version", () => {
    renderTab();
    fireEvent.change(screen.getByLabelText(messages.form.description), {
      target: { value: "Use when a diff adds a credential" },
    });
    expect(screen.queryByText("Saving creates v4")).not.toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(updateMutate).toHaveBeenCalledTimes(1);
    expect(updateMutate.mock.calls[0]![0]).toEqual({
      id: "sk1",
      patch: { description: "Use when a diff adds a credential" },
    });
  });

  it("a body edit announces v{N+1} and sends the body", () => {
    renderTab();
    fireEvent.change(screen.getByDisplayValue(/# Secret leakage gate/), {
      target: { value: "# Secret leakage gate\n- rule\n- new rule" },
    });
    expect(screen.getByText("Saving creates v4")).toBeInTheDocument();
    fireEvent.click(saveButton());
    expect(updateMutate.mock.calls[0]![0].patch).toEqual({
      body: "# Secret leakage gate\n- rule\n- new rule",
    });
  });

  it("an invalid (non kebab-case) name blocks saving", () => {
    renderTab();
    fireEvent.change(screen.getByLabelText(messages.form.name), { target: { value: "Bad Name" } });
    expect(screen.getByText(messages.form.nameError)).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();
  });
});
