import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import masonCommon from "../../../messages/en/masonCommon.json";
import { ApiError } from "@/lib/api";
import { MasonErrorState } from "./MasonErrorState";

function renderError(error: unknown, onRetry = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ masonCommon }}>
      <MasonErrorState error={error} onRetry={onRetry} />
    </NextIntlClientProvider>,
  );
  return onRetry;
}

afterEach(cleanup);

describe("MasonErrorState", () => {
  it("shows the CLI path and the FLOW_ENGINE instruction, no setting", () => {
    renderError(new ApiError("x", 503, "MASON_NOT_INSTALLED", { cliPath: "/opt/flow/bin/flow-engine" }));
    const alert = screen.getByRole("alert");
    // the resolved path and the env variable instruction are shown
    expect(alert).toHaveTextContent("/opt/flow/bin/flow-engine");
    expect(alert).toHaveTextContent(/FLOW_ENGINE/);
    expect(alert).toHaveTextContent(/restart the server/i);
    // no mention of a setting
    expect(alert.textContent ?? "").not.toMatch(/settings?\b/i);
  });

  it("shows the missing home folder", () => {
    renderError(new ApiError("x", 503, "MASON_HOME_MISSING", { flowHome: "~/flow" }));
    // the folder from details is named
    expect(screen.getByRole("alert")).toHaveTextContent("~/flow");
  });

  it("timeout has a Retry button that calls onRetry; busy names the run", () => {
    const onRetry = renderError(new ApiError("x", 504, "MASON_TIMEOUT"));
    // click on Retry calls the callback once
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
    cleanup();
    renderError(new ApiError("x", 409, "MASON_BUSY"));
    // busy text explains who holds the ticket
    expect(screen.getByRole("alert")).toHaveTextContent(/another run holds the ticket/i);
  });

  it("renders a BAD_OUTPUT excerpt as text, never as HTML", () => {
    renderError(new ApiError("x", 502, "MASON_BAD_OUTPUT", { excerpt: "<img src=x onerror=alert(1)>" }));
    const alert = screen.getByRole("alert");
    // the markup is visible as text and no img element exists
    expect(alert).toHaveTextContent("<img src=x onerror=alert(1)>");
    expect(alert.querySelector("img")).toBeNull();
    // the old-CLI update hint is shown
    expect(alert).toHaveTextContent(/update flow-engine/i);
  });

  it("not_found has no Retry button", () => {
    renderError(new ApiError("x", 404, "not_found"));
    // a missing ticket cannot be fixed by retrying
    expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
    expect(screen.getByRole("alert")).toHaveTextContent(/ticket not found/i);
  });
});
