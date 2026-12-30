import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../../../../../../../../messages/en/externalFindings.json";

vi.mock("@/components/translate", () => ({ Translate: () => null }));

import { CommentBody } from "./CommentBody";

afterEach(cleanup);

const show = (body: string, is_person = false) =>
  render(
    <NextIntlClientProvider locale="en" messages={{ externalFindings: messages }}>
      <CommentBody body={body} is_person={is_person} />
    </NextIntlClientProvider>,
  );
const BODY = "<!-- hidden note -->\n**No open issues**\n\n<details>\n<summary>More</summary>\n\n| File |\n| --- |\n| a.ts |\n</details>";

describe("CommentBody", () => {
  it("folds a bot's details and shows a real table inside", () => {
    show(BODY);
    // expected: the fold starts closed and the table is a table
    expect(screen.getByText("More").closest("details")!.open).toBe(false);
    expect(document.querySelector("table")!.textContent).toContain("a.ts");
  });

  it("opens the details of a person", () => {
    show(BODY, true);
    // expected: nothing a person wrote is folded
    expect(screen.getByText("More").closest("details")!.open).toBe(true);
  });

  it("shows every character on request, only when there is markup", () => {
    show(BODY);
    fireEvent.click(screen.getByRole("button", { name: "Show original" }));
    // expected: the hidden service comment is readable
    expect(screen.getByText(/hidden note/).textContent).toBe(BODY);
    cleanup();
    show("Looks good.");
    // expected: no button for a plain sentence
    expect(screen.queryByRole("button")).toBeNull();
  });
});
