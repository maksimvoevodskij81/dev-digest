import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ConfirmDeleteModal } from "./ConfirmDeleteModal";

afterEach(cleanup);

function setup(over: Partial<React.ComponentProps<typeof ConfirmDeleteModal>> = {}) {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  const parentClick = vi.fn();
  render(
    <div onClick={parentClick}>
      <ConfirmDeleteModal
        title="Delete skill?"
        body="This cannot be undone."
        confirmLabel="Delete"
        cancelLabel="Cancel"
        pendingLabel="Deleting…"
        onConfirm={onConfirm}
        onCancel={onCancel}
        {...over}
      />
    </div>,
  );
  return { onConfirm, onCancel, parentClick };
}

describe("ConfirmDeleteModal", () => {
  it("renders title and body in a dialog", () => {
    setup();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Delete skill?")).toBeInTheDocument();
    expect(screen.getByText("This cannot be undone.")).toBeInTheDocument();
  });

  it("calls onConfirm and does not bubble the click to the parent", () => {
    const { onConfirm, parentClick } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(parentClick).not.toHaveBeenCalled();
  });

  it("cancels via Cancel and via the × close button", () => {
    const { onCancel } = setup();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it("shows the pending label and disables actions while pending", () => {
    const { onConfirm } = setup({ pending: true });
    const confirm = screen.getByRole("button", { name: "Deleting…" });
    expect(confirm).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Close" })).toBeNull();
    fireEvent.click(confirm);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
