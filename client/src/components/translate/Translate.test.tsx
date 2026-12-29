import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import shell from "../../../messages/en/shell.json";
import { api } from "@/lib/api";
import { Translate } from "./Translate";

const show = (enabled: boolean) => {
  vi.spyOn(api, "get").mockResolvedValue({ translate_enabled: enabled });
  return render(
    <QueryClientProvider client={new QueryClient()}>
      <NextIntlClientProvider locale="en" messages={{ shell }}><Translate text="Mason says: finish" /></NextIntlClientProvider>
    </QueryClientProvider>,
  );
};
const post = vi.spyOn(api, "post");
beforeEach(() => { post.mockReset().mockResolvedValue({ text: "Mason советует доделать" }); });
afterEach(() => { cleanup(); });

describe("Translate", () => {
  it("shows nothing while the setting is off", async () => {
    const { container } = show(false);
    await vi.waitFor(() => expect(api.get).toHaveBeenCalled());
    // no trace of the feature for a demo
    expect(container).toBeEmptyDOMElement();
  });

  it("asks only after a click, and once", async () => {
    show(true);
    const icon = await screen.findByRole("button", { name: "Translate" });
    // the call is paid: opening the page must not make it
    expect(post).not.toHaveBeenCalled();
    fireEvent.click(icon);
    expect(await screen.findByText("Mason советует доделать")).toBeInTheDocument();
    fireEvent.click(icon);
    // a second click hides the text
    expect(screen.queryByText("Mason советует доделать")).toBeNull();
    fireEvent.click(icon);
    // and a third one shows the kept answer without a new call
    expect(screen.getByText("Mason советует доделать")).toBeInTheDocument();
    expect(post).toHaveBeenCalledTimes(1);
  });

  it("says why it failed, and a click asks again", async () => {
    post.mockRejectedValueOnce(new Error("limit reached"));
    show(true);
    fireEvent.click(await screen.findByRole("button", { name: "Translate" }));
    expect(await screen.findByText(/limit reached/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Translate" }));
    expect(await screen.findByText("Mason советует доделать")).toBeInTheDocument();
  });
});
