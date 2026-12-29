import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../../messages/en/masonCommon.json";

const h = vi.hoisted(() => ({ runs: undefined as { writesEnabled: boolean } | undefined }));
vi.mock("@/lib/hooks/mason", () => ({ useMasonRuns: () => ({ data: h.runs }) }));

import { MasonButtonsOffNote } from "./MasonButtonsOffNote";

afterEach(cleanup);

describe("MasonButtonsOffNote", () => {
  it.each([
    // expected: shown only when the server says the buttons are off, not while it is still loading
    [{ writesEnabled: false }, 1],
    [{ writesEnabled: true }, 0],
    [undefined, 0],
  ])("runs %j -> %i link to the inbox", (runs, links) => {
    h.runs = runs;
    render(
      <NextIntlClientProvider locale="en" messages={{ masonCommon: messages }}>
        <MasonButtonsOffNote />
      </NextIntlClientProvider>,
    );
    expect(screen.queryAllByRole("link", { name: "Turn them on in the Mason inbox" })).toHaveLength(links);
  });
});
