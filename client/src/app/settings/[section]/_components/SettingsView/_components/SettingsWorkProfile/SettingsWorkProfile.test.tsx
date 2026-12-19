import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/settings.json";
import { SettingsWorkProfile } from "./SettingsWorkProfile";

const mutate = vi.fn();
const modelsHook = vi.fn();
vi.mock("@/lib/hooks", () => ({
  useSettings: () => ({ data: { work_owners: [], work_models: { review: "claude-sonnet-5-5", cheap: "claude-haiku-5-5" } } }),
  useUpdateSettings: () => ({ mutate, isPending: false }),
}));
vi.mock("@/lib/hooks/agents", () => ({
  useProviderModels: (p: string) => modelsHook(p),
}));

function renderPanel() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ settings: messages }}>
      <SettingsWorkProfile />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  mutate.mockReset();
  modelsHook.mockReset();
});

describe("SettingsWorkProfile", () => {
  it("saves the trimmed owner list with PUT-style patch", () => {
    modelsHook.mockReturnValue({ data: [] });
    renderPanel();
    fireEvent.change(screen.getByPlaceholderText(messages.workProfile.ownersPlaceholder), {
      target: { value: " SkillsTown \n\n" },
    });
    fireEvent.click(screen.getByRole("button", { name: messages.workProfile.save }));
    // Only the cleaned owners are sent.
    expect(mutate).toHaveBeenCalledWith({ work_owners: ["SkillsTown"] }, expect.anything());
  });

  it("blocks save and shows an error for a 40-char owner", () => {
    modelsHook.mockReturnValue({ data: [] });
    renderPanel();
    fireEvent.change(screen.getByPlaceholderText(messages.workProfile.ownersPlaceholder), {
      target: { value: "a".repeat(40) },
    });
    expect(screen.getByRole("alert").textContent).toContain("39");
    const btn = screen.getByRole("button", { name: messages.workProfile.save }) as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
  });

  it("asks only for Anthropic models and lists them in the pickers", () => {
    modelsHook.mockReturnValue({ data: [{ id: "claude-opus-test" }] });
    renderPanel();
    // Every call is for the anthropic provider (AC-15).
    expect(modelsHook.mock.calls.every((c) => c[0] === "anthropic")).toBe(true);
    // Defaults are shown as the current values.
    expect(screen.getByText("claude-sonnet-5-5")).toBeTruthy();
    expect(screen.getByText("claude-haiku-5-5")).toBeTruthy();
    fireEvent.click(screen.getByText("claude-sonnet-5-5"));
    expect(screen.getByText("claude-opus-test")).toBeTruthy();
  });

  it("saves a picked model into work_models", () => {
    modelsHook.mockReturnValue({ data: [{ id: "claude-opus-test" }] });
    renderPanel();
    fireEvent.click(screen.getByText("claude-sonnet-5-5"));
    fireEvent.click(screen.getByText("claude-opus-test"));
    expect(mutate).toHaveBeenCalledWith({
      work_models: { review: "claude-opus-test", cheap: "claude-haiku-5-5" },
    });
  });
});
