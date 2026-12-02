import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionSkillDraft, ConventionSkillMode } from "@devdigest/shared/contracts/conventions";
import messages from "../../../../../../../../../messages/en/conventions.json";

const DRAFTS: Record<ConventionSkillMode, ConventionSkillDraft[]> = {
  single: [
    { name: "repo-conventions", description: "House rules", body: "# Repo conventions\n- a\n- b", convention_ids: ["a", "b"] },
  ],
  "per-category": [
    { name: "repo-conventions-naming", description: "Naming", body: "# Naming\n- a", convention_ids: ["a"] },
    { name: "repo-conventions-errors", description: "Errors", body: "# Errors\n- b", convention_ids: ["b"] },
  ],
};

const draftCalls: ConventionSkillMode[] = [];
let draftsError: Error | null = null;
const createMutate = vi.fn();
const toastSuccess = vi.fn();

vi.mock("@/lib/hooks/conventions", () => ({
  useConventionSkillDrafts: (_repoId: string, mode: ConventionSkillMode) => {
    draftCalls.push(mode);
    return draftsError
      ? { data: undefined, isLoading: false, isError: true, error: draftsError }
      : { data: DRAFTS[mode], isLoading: false, isError: false, error: null };
  },
  useCreateConventionSkills: () => ({ mutate: createMutate, isPending: false }),
}));
vi.mock("@/lib/toast", () => ({ useToast: () => ({ success: toastSuccess, error: vi.fn() }) }));

import { CreateConventionSkillModal } from "./CreateConventionSkillModal";

afterEach(() => {
  cleanup();
  draftCalls.length = 0;
  draftsError = null;
  createMutate.mockReset();
  toastSuccess.mockReset();
});

function setup() {
  const onClose = vi.fn();
  const onCreated = vi.fn();
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <CreateConventionSkillModal
        repoId="r1"
        repoName="acme/web"
        acceptedCount={2}
        onClose={onClose}
        onCreated={onCreated}
      />
    </NextIntlClientProvider>,
  );
  return { onClose, onCreated };
}

describe("CreateConventionSkillModal", () => {
  it("explains the merge and defaults to One skill", () => {
    setup();
    expect(screen.getByRole("note")).toHaveTextContent(
      "Merged from 2 accepted conventions in acme/web. Everything below is editable before you save.",
    );
    expect(screen.getByRole("radio", { name: "One skill" })).toBeChecked();
    expect(draftCalls.at(-1)).toBe("single");
    expect(screen.getByDisplayValue("repo-conventions")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeEnabled();
  });

  it("submits the edited name, description and body", () => {
    const { onClose, onCreated } = setup();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "acme-conventions" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "  Edited desc " } });
    fireEvent.change(screen.getByLabelText("Body"), { target: { value: "# Edited\n- only a" } });
    fireEvent.click(screen.getByRole("button", { name: "Create skill" }));

    expect(createMutate).toHaveBeenCalledTimes(1);
    expect(createMutate.mock.calls[0]![0]).toEqual({
      skills: [{ name: "acme-conventions", description: "Edited desc", body: "# Edited\n- only a" }],
    });
    // success → toast, callback, close
    const created = [{ id: "s1", name: "acme-conventions" }];
    createMutate.mock.calls[0]![1].onSuccess(created);
    expect(toastSuccess).toHaveBeenCalledWith(expect.stringContaining("acme-conventions"));
    expect(onCreated).toHaveBeenCalledWith(created);
    expect(onClose).toHaveBeenCalled();
  });

  it("shows a ≈ token estimate for the body", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Body"), { target: { value: "x".repeat(40) } });
    expect(screen.getByText("≈10 tokens")).toBeInTheDocument();
  });

  it("One per category requests that mode and creates N skills", () => {
    setup();
    fireEvent.click(screen.getByRole("radio", { name: "One per category" }));
    expect(draftCalls.at(-1)).toBe("per-category");
    const naming = screen.getByRole("region", { name: "Skill 1 of 2" });
    fireEvent.change(within(naming).getByLabelText("Description"), { target: { value: "Naming rules" } });
    fireEvent.click(screen.getByRole("button", { name: "Create 2 skills" }));
    expect(createMutate.mock.calls[0]![0].skills).toEqual([
      { name: "repo-conventions-naming", description: "Naming rules", body: "# Naming\n- a" },
      { name: "repo-conventions-errors", description: "Errors", body: "# Errors\n- b" },
    ]);
  });

  it("blocks submit on an invalid name", () => {
    setup();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Bad Name" } });
    expect(screen.getByText(messages.modal.nameError)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
  });

  it("shows the server error when drafts cannot be built (422)", () => {
    draftsError = new Error("Accept at least one convention first");
    setup();
    expect(screen.getByRole("alert")).toHaveTextContent("Accept at least one convention first");
    expect(screen.getByRole("button", { name: "Create skill" })).toBeDisabled();
  });
});
