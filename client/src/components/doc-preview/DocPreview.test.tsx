import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/context.json";

let state: Record<string, unknown> = {};
vi.mock("@/lib/hooks/project-context", () => ({
  useProjectDocContent: () => ({ isLoading: false, isError: false, refetch: vi.fn(), ...state }),
}));

import { DocPreview } from "./DocPreview";

afterEach(() => {
  cleanup();
  state = {};
});

const renderIt = () =>
  render(
    <NextIntlClientProvider locale="en" messages={{ context: messages }}>
      <DocPreview repoId="r1" path="specs/a.md" />
    </NextIntlClientProvider>,
  );
const content = (text: string, truncated = false) => ({
  data: { path: "specs/a.md", type: "spec", tokens: 3, text, truncated },
});

describe("DocPreview", () => {
  it("renders <script> text inertly", () => {
    state = content("hello <script>alert(1)</script>");
    const { container } = renderIt();
    expect(container.querySelector("script")).toBeNull();
  });

  it("renders no <img> for a remote image", () => {
    state = content("![x](https://evil/x.png)");
    const { container } = renderIt();
    expect(container.querySelector("img")).toBeNull();
  });

  it("has a focusable labelled region, a truncated notice and a plain toggle", () => {
    state = content("# Title", true);
    renderIt();
    const region = screen.getByRole("region", { name: "Preview of specs/a.md" });
    expect(region.getAttribute("tabindex")).toBe("0");
    expect(screen.getByText(/Preview is cut/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Plain text" }));
    expect(region.querySelector("pre")?.textContent).toBe("# Title");
  });

  it("shows loading and error states", () => {
    state = { isLoading: true };
    renderIt();
    expect(screen.getByRole("status")).toBeInTheDocument();
    cleanup();
    state = { isError: true, data: { text: "stale" } };
    renderIt();
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("stale")).toBeNull();
  });
});
