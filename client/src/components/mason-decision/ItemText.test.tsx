import { describe, it, expect, afterEach, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import masonCommon from "../../../messages/en/masonCommon.json";
import { ItemText } from "./ItemText";

vi.mock("@/components/translate", () => ({ Translate: () => null }));

const show = (title: string) => render(<NextIntlClientProvider locale="en" messages={{ masonCommon }}><ItemText title={title} /></NextIntlClientProvider>);
afterEach(cleanup);

describe("ItemText", () => {
  it("shows the plain words, one line per comment, and folds the rest", () => {
    show('PR #7: alice wrote "a". Mason thinks: not a problem | bob wrote "b". Mason thinks: real Details: c1 PR #7: triage of 2');
    expect(screen.getByText('PR #7: alice wrote "a". Mason thinks: not a problem')).toBeInTheDocument();
    expect(screen.getByText('bob wrote "b". Mason thinks: real')).toBeInTheDocument();
    // the full text is there, but closed
    expect(screen.getByText("c1 PR #7: triage of 2").closest("details")).not.toHaveAttribute("open");
  });
  it("shows another text as it is", () => {
    show("Approve c1? a | b");
    expect(screen.getByText("Approve c1? a | b")).toBeInTheDocument();
    expect(screen.queryByText("Full text from Mason")).toBeNull();
  });
});
