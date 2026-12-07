import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillImportPreview } from "@devdigest/shared/contracts/skills";
import messages from "../../../../../../../messages/en/skills.json";

const PREVIEW: SkillImportPreview = {
  name: "deprecation-policy",
  description: "Use when a PR removes an endpoint",
  type: "rubric",
  body: "# Deprecation policy\n- keep the old route",
  source_file: "SKILL.md",
  ignored_files: ["scripts/run.sh"],
};

const previewMutate = vi.fn();
const createMutate = vi.fn();
let previewState: { isError: boolean; error: Error | null; data?: SkillImportPreview } = {
  isError: false,
  error: null,
};

vi.mock("../../../../../../lib/hooks/skills", () => ({
  useImportSkillPreview: () => ({
    mutate: previewMutate,
    reset: vi.fn(),
    isPending: false,
    ...previewState,
  }),
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
}));
vi.mock("../../../../../../lib/toast", () => ({ useToast: () => ({ success: vi.fn(), error: vi.fn() }) }));
// jsdom's File has no arrayBuffer(); keep the real size check, fake only the byte reading.
const FILE_TEXT = "---\nname: deprecation-policy\n---\n# Rules";
vi.mock("./helpers", async (orig) => ({
  ...(await orig<typeof import("./helpers")>()),
  fileToBase64: async () => btoa(FILE_TEXT),
}));

import { ImportSkillModal } from "./ImportSkillModal";

afterEach(() => {
  cleanup();
  previewMutate.mockReset();
  createMutate.mockReset();
  previewState = { isError: false, error: null };
});

function renderModal() {
  const onClose = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <ImportSkillModal onClose={onClose} />
    </NextIntlClientProvider>,
  );
  return { onClose, input: screen.getByLabelText(messages.import.fileLabel) as HTMLInputElement };
}

const mdFile = (size?: number) => {
  const f = new File(["---\nname: deprecation-policy\n---\n# Rules"], "deprecation-policy.md", {
    type: "text/markdown",
  });
  if (size !== undefined) Object.defineProperty(f, "size", { value: size });
  return f;
};

describe("ImportSkillModal", () => {
  it("rejects a file over 5 MB before uploading", async () => {
    const { input } = renderModal();
    fireEvent.change(input, { target: { files: [mdFile(6 * 1024 * 1024)] } });
    expect(await screen.findByRole("alert")).toHaveTextContent(/5 MB|too large/i);
    expect(previewMutate).not.toHaveBeenCalled();
  });

  it("uploads as base64, shows the editable preview with the untrusted warning, saves as imported", async () => {
    previewMutate.mockImplementation((_req, opts) => {
      previewState = { ...previewState, data: PREVIEW };
      opts?.onSuccess?.(PREVIEW);
    });
    const { input } = renderModal();
    fireEvent.change(input, { target: { files: [mdFile()] } });

    await waitFor(() => expect(previewMutate).toHaveBeenCalledTimes(1));
    const [req] = previewMutate.mock.calls[0]!;
    expect(req.filename).toBe("deprecation-policy.md");
    expect(atob(req.content_base64)).toContain("# Rules");

    expect(await screen.findByDisplayValue("deprecation-policy")).toBeInTheDocument();
    expect(screen.getByRole("note")).toHaveTextContent(messages.import.warning);
    expect(screen.getByText("scripts/run.sh")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: messages.import.save }));
    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0]).toMatchObject({
      name: "deprecation-policy",
      type: "rubric",
      source: "imported_url",
    });
  });

  it("shows a server preview error inline", () => {
    previewState = { isError: true, error: new Error("Unsupported file type") };
    renderModal();
    expect(screen.getByRole("alert")).toHaveTextContent("Unsupported file type");
  });

  it("clears the file input so the same file can be picked again", async () => {
    const { input } = renderModal();
    fireEvent.change(input, { target: { files: [mdFile()] } });
    await waitFor(() => expect(previewMutate).toHaveBeenCalled());
    expect(input.value).toBe("");
  });
});
