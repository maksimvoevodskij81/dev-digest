import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../messages/en/settings.json";
import { SettingsApiKeys } from "./SettingsApiKeys";

/** S11 (security hardening) — a verified key leaves the input; a failed one stays for fixing. */

const mutateAsync = vi.fn();
vi.mock("@/lib/hooks", () => ({
  useTestConnection: () => ({ mutateAsync, isPending: false }),
  useSecretsStatus: () => ({ data: { openai: true, anthropic: false, openrouter: false, github: false, github_work: true } }),
}));

function renderView() {
  return render(
    <NextIntlClientProvider locale="en" messages={{ settings: messages }}>
      <SettingsApiKeys />
    </NextIntlClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  mutateAsync.mockReset();
});

async function typeAndTest(value: string) {
  const input = screen.getAllByPlaceholderText(messages.apiKeys.placeholder)[0] as HTMLInputElement;
  fireEvent.change(input, { target: { value } });
  fireEvent.click(screen.getAllByRole("button", { name: messages.apiKeys.testConnection })[0]!);
  return input;
}

describe("SettingsApiKeys", () => {
  it("clears the input after the key is verified and saved", async () => {
    mutateAsync.mockResolvedValue({ provider: "openai", ok: true, message: "OK — 3 models available" });
    renderView();
    const input = await typeAndTest("sk-new");
    await screen.findByText("OK — 3 models available");
    expect(mutateAsync).toHaveBeenCalledWith(expect.objectContaining({ key: "sk-new" }));
    await waitFor(() => expect(input.value).toBe(""));
  });

  it("keeps the input when the check fails, so the typo can be fixed", async () => {
    mutateAsync.mockResolvedValue({ provider: "openai", ok: false, message: "401 — key not saved" });
    renderView();
    const input = await typeAndTest("sk-typo");
    await screen.findByText("401 — key not saved");
    expect(input.value).toBe("sk-typo");
  });

  it("renders 5 key rows including the work GitHub token", () => {
    renderView();
    expect(screen.getByText("GitHub token (work)")).toBeTruthy();
    expect(screen.getAllByPlaceholderText(messages.apiKeys.placeholder)).toHaveLength(5);
  });

  it("Test connection for the work token posts provider github_work and the key", async () => {
    mutateAsync.mockResolvedValue({ provider: "github_work", ok: true, message: "OK work" });
    renderView();
    const input = screen.getAllByPlaceholderText(messages.apiKeys.placeholder)[4] as HTMLInputElement;
    fireEvent.change(input, { target: { value: "ghp_work_fake" } });
    fireEvent.click(screen.getAllByRole("button", { name: messages.apiKeys.testConnection })[4]!);
    await screen.findByText("OK work");
    expect(mutateAsync).toHaveBeenCalledWith({ provider: "github_work", key: "ghp_work_fake" });
  });

  it("never puts a stored key value in the DOM when github_work is configured", () => {
    const { container } = renderView();
    // Configured badge shows, inputs are empty (never prefilled).
    expect(screen.getAllByText(messages.apiKeys.configured).length).toBeGreaterThan(0);
    for (const i of container.querySelectorAll("input")) expect((i as HTMLInputElement).value).toBe("");
  });
});
