import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { Agent } from "@devdigest/shared";
import ci from "../../../../../../../../../../messages/en/ci.json";

const preview = vi.fn();
const exportCall = vi.fn();
const WF_PATH = ".github/workflows/devdigest-review.yml";
const GOOD_WF = `permissions:\n  contents: read\n  pull-requests: write\n`;
const mkPreview = (wf = GOOD_WF) => ({
  files: [
    { path: ".devdigest/agents/a.yaml", contents: "name: a", editable: false },
    { path: ".devdigest/runner/package.json", contents: "{}", editable: false },
    { path: WF_PATH, contents: wf, editable: true },
    { path: ".devdigest/runner/index.js", contents: "(bundled runner)", editable: false },
  ],
  workflow_path: WF_PATH,
  check_name: "devdigest-review-a",
  manifest_hash: "h",
  runner_bytes: 2048,
});

vi.mock("@/lib/hooks/ci", () => ({
  useCiPreview: () => ({ mutateAsync: (b: unknown) => preview(b) }),
  useCiExport: () => ({ mutateAsync: (b: unknown) => exportCall(b) }),
}));
vi.mock("@/lib/hooks/core", () => ({
  useRepos: () => ({
    data: [
      { id: "1", full_name: "acme/api", default_branch: "develop" },
      { id: "2", full_name: "acme/web", default_branch: "main" },
    ],
  }),
}));
vi.mock("@/lib/hooks/skills", () => ({
  useAgentSkillLinks: () => ({ data: [{ agent_id: "ag", skill_id: "s1", order: 0 }] }),
  useSkills: () => ({ data: [{ id: "s1", name: "secret-gate" }] }),
}));

import { ExportWizard } from "./ExportWizard";

const agent = { provider: "openrouter", id: "ag", name: "Sec Bot", model: "gpt-x" } as Agent;

function renderWizard(props: Partial<React.ComponentProps<typeof ExportWizard>> = {}) {
  return render(
    <NextIntlClientProvider locale="en" messages={{ ci }}>
      <ExportWizard agent={agent} onClose={vi.fn()} {...props} />
    </NextIntlClientProvider>,
  );
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const toPreview = async () => {
  click("Continue");
  await screen.findByRole("textbox");
};

beforeEach(() => {
  preview.mockResolvedValue(mkPreview());
});
afterEach(() => {
  cleanup();
  preview.mockReset();
  exportCall.mockReset();
});

describe("ExportWizard", () => {
  it("shows 4 steps, repo/agent/skills, and disabled targets (AC-1, AC-3, AC-5)", () => {
    renderWizard();
    for (const l of ["Target", "Preview", "Configure", "Install"]) expect(screen.getByText(l)).toBeInTheDocument();
    expect(screen.getByText(/secret-gate/)).toBeInTheDocument();
    expect(screen.getByText("gpt-x")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: /GitHub Actions/ })).toBeEnabled();
    expect(screen.getByRole("radio", { name: /CircleCI/ })).toBeDisabled();
    expect(screen.getAllByText("Not available yet")).toHaveLength(3);
  });

  it("Preview lists files incl. the runner entry with its size; Back keeps the edit (AC-2, AC-6, AC-7)", async () => {
    renderWizard();
    await toPreview();
    expect(preview).toHaveBeenCalledWith(expect.objectContaining({ repo: "acme/api", base: "develop", action: "files" }));
    expect(screen.getByText(".devdigest/runner/index.js")).toBeInTheDocument();
    expect(screen.getByText("2.0 KB")).toBeInTheDocument();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GOOD_WF + "# mine\n" } });
    click("Back");
    expect(screen.getByRole("combobox")).toHaveValue("acme/api");
    click("Continue");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("# mine");
    expect(preview).toHaveBeenCalledTimes(1);
    expect(exportCall).not.toHaveBeenCalled();
  });

  it("keyboard: takes focus, disables the page behind, Esc closes and gives focus back (NF-7)", () => {
    const opener = document.body.appendChild(document.createElement("button"));
    opener.focus();
    const onClose = vi.fn();
    const { unmount } = renderWizard({ onClose });
    expect(document.activeElement).toContainElement(screen.getByRole("dialog"));
    expect(opener).toHaveAttribute("inert");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
    unmount();
    expect(opener).not.toHaveAttribute("inert");
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("Esc inside the overwrite dialog closes only the dialog and keeps the edit (AC-11)", async () => {
    const onClose = vi.fn();
    const listen = vi.spyOn(document, "addEventListener");
    renderWizard({ onClose });
    await toPreview();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GOOD_WF + "# mine\n" } });
    click("Continue");
    fireEvent.click(screen.getByRole("checkbox", { name: "reopened" }));
    fireEvent.keyDown(screen.getByRole("button", { name: "Replace edits" }), { key: "Escape" });
    expect(screen.queryByRole("button", { name: "Replace edits" })).toBeNull();
    // jsdom cannot show the browser bug (React re-renders between the two Esc listeners), so check its cause:
    // the wizard must listen in the capture phase, before the dialog clears pendingChange.
    expect(listen).toHaveBeenCalledWith("keydown", expect.any(Function), true);
    listen.mockRestore();
    expect(onClose).not.toHaveBeenCalled();
    click("Back");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("# mine");
  });

  it("an agent that does not use OpenRouter is refused with a reason", () => {
    renderWizard({ agent: { ...agent, provider: "anthropic" } });
    expect(screen.getByRole("alert")).toHaveTextContent("CI runs work only with OpenRouter. This agent uses anthropic.");
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });

  it("pull_request_target edit warns and Continue stays enabled (AC-8)", async () => {
    renderWizard();
    await toPreview();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "on:\n  pull_request_target:\n" + GOOD_WF } });
    expect(screen.getByRole("alert")).toHaveTextContent("pull_request_target");
    expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
  });

  it("event text in a run line shows a readable warning (AC-8)", async () => {
    renderWizard();
    await toPreview();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GOOD_WF + '\n      - run: echo "${{ github.head_ref }}"\n' } });
    expect(screen.getByRole("alert")).toHaveTextContent("This can allow shell injection.");
  });

  it("last trigger cannot be unticked (AC-9)", async () => {
    renderWizard();
    await toPreview();
    click("Continue");
    const opened = screen.getByRole("checkbox", { name: "opened" });
    const sync = screen.getByRole("checkbox", { name: "synchronize" });
    fireEvent.click(opened);
    await waitFor(() => expect(opened).toHaveAttribute("aria-checked", "false"));
    fireEvent.click(sync);
    expect(sync).toHaveAttribute("aria-checked", "true");
  });

  it("Configure change after an edit asks first; confirm regenerates (AC-11)", async () => {
    renderWizard();
    await toPreview();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GOOD_WF + "# mine\n" } });
    click("Continue");
    fireEvent.click(screen.getByRole("radio", { name: "None (exit code only)" }));
    expect(screen.getByText("Replace your edits?")).toBeInTheDocument();
    expect(preview).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Replace edits" }));
    await waitFor(() => expect(preview).toHaveBeenCalledTimes(2));
    expect(preview).toHaveBeenLastCalledWith(expect.objectContaining({ post_as: "none" }));
    expect(preview.mock.calls[1]![0]).not.toHaveProperty("workflow_text");
  });

  it("a late old preview response does not overwrite a newer one", async () => {
    let resolveOld!: (v: unknown) => void;
    preview.mockReturnValueOnce(new Promise((r) => (resolveOld = r)));
    preview.mockResolvedValueOnce(mkPreview(GOOD_WF + "# new\n"));
    renderWizard();
    click("Continue"); // call 1 (pending)
    click("Back");
    fireEvent.change(screen.getByRole("combobox"), { target: { value: "acme/web" } }); // invalidates call 1
    click("Continue"); // call 2
    const box = (await screen.findByRole("textbox")) as HTMLTextAreaElement;
    await act(async () => resolveOld(mkPreview(GOOD_WF + "# old\n")));
    expect(box.value).toContain("# new");
  });

  it("sends workflow_text only when edited; Open PR error keeps edits, offers retry + zip (AC-12, AC-18)", async () => {
    exportCall.mockRejectedValueOnce(new Error("no rights"));
    renderWizard();
    await toPreview();
    fireEvent.change(screen.getByRole("textbox"), { target: { value: GOOD_WF + "# mine\n" } });
    click("Continue");
    click("Continue");
    expect(exportCall).not.toHaveBeenCalled();
    click("Open PR");
    expect(await screen.findByRole("alert")).toHaveTextContent("no rights");
    expect(exportCall).toHaveBeenCalledWith(expect.objectContaining({ action: "open_pr", workflow_text: GOOD_WF + "# mine\n" }));
    expect(screen.getByRole("button", { name: "Retry" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Download zip" })).toBeEnabled();
    click("Back");
    click("Back");
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toContain("# mine");
  });

  it("both actions are disabled in flight; success shows secret name only and https link (AC-16, AC-17)", async () => {
    let done!: (v: unknown) => void;
    exportCall.mockReturnValueOnce(new Promise((r) => (done = r)));
    renderWizard();
    await toPreview();
    click("Continue");
    click("Continue");
    click("Open PR");
    expect(screen.getByRole("button", { name: "Download zip" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Installing…" })).toBeDisabled();
    expect(exportCall.mock.calls[0]![0]).not.toHaveProperty("workflow_text");
    await act(async () =>
      done({ installation: { check_name: "devdigest-review-a" }, files: [], pr_url: "javascript:alert(1)", zip_base64: null }),
    );
    expect(screen.getByText(/OPENROUTER_API_KEY/)).toBeInTheDocument();
    expect(screen.getByText(/devdigest-review-a/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.queryByPlaceholderText(/key|secret/i)).toBeNull();
  });

  it("renders the PR link for an https URL", async () => {
    exportCall.mockResolvedValueOnce({ installation: { check_name: "c" }, files: [], pr_url: "https://github.com/a/b/pull/1", zip_base64: null });
    renderWizard();
    await toPreview();
    click("Continue");
    click("Continue");
    click("Open PR");
    expect(await screen.findByRole("link", { name: "View pull request" })).toHaveAttribute("href", "https://github.com/a/b/pull/1");
  });

  it("Update opens at Preview and keeps the installation's repo, triggers and post mode (AC-53)", async () => {
    renderWizard({ initialStep: 1, installation: { repo: "acme/web", triggers: ["reopened"], post_as: "none" } });
    await screen.findByRole("textbox");
    expect(preview).toHaveBeenCalledWith(
      expect.objectContaining({ repo: "acme/web", base: "main", triggers: ["reopened"], post_as: "none" }),
    );
  });

  it("shows the server's reason when the preview fails (AC-20)", async () => {
    preview.mockReset();
    preview.mockRejectedValueOnce(new Error('Agent "model" is not valid for CI export'));
    renderWizard();
    click("Continue");
    expect(await screen.findByRole("alert")).toHaveTextContent('"model"');
    expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
  });
});
