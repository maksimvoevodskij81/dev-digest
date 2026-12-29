import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import masonCommon from "../../../messages/en/masonCommon.json";
import { ActivityPanel, StageBar, WorkTime } from ".";

const show = (ui: React.ReactElement) => render(<NextIntlClientProvider locale="en" messages={{ masonCommon }}>{ui}</NextIntlClientProvider>);
const steps = () => [...document.querySelectorAll("[data-step]")].map((x) => x.getAttribute("data-step"));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-01-01T10:00:00Z"));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("StageBar", () => {
  const stages = ["intake", "plan", "build", "done"];
  it("marks the steps before, now and ahead", () => {
    show(<StageBar stages={stages} current="plan" working />);
    expect(steps()).toEqual(["done", "now", "ahead", "ahead"]);
    expect(screen.getByText("step 2 of 4")).toBeInTheDocument();
  });
  it("is full when the ticket is done, and only a name without a list", () => {
    show(<StageBar stages={stages} current="done" working={false} />);
    expect(steps()).toEqual(["done", "done", "done", "done"]);
    cleanup();
    show(<StageBar current="plan" working={false} />);
    expect(steps()).toEqual([]);
    expect(screen.getByText("plan")).toBeInTheDocument();
  });
});

describe("ActivityPanel", () => {
  const done = [{ say: "Wrote the code, 5 files changed", at: "2026-01-01T09:58:00Z" }];
  it("says what Mason does now, for how long, and what is finished", () => {
    show(<ActivityPanel working activity={{ now: { say: "Building and running the tests", since: "2026-01-01T09:59:00Z" }, done, round: { n: 1, asked: true } }} />);
    // the ticking time is outside the status text, or a screen reader would read it every second
    expect(screen.getByRole("status")).toHaveTextContent(/^Mason is workingBuilding and running the tests$/);
    expect(screen.getByText("1m 00s")).toBeInTheDocument();
    expect(screen.getByText(/Wrote the code, 5 files changed/)).toBeInTheDocument();
    // the first fix round is the second round of the ticket
    expect(screen.getByText("Round 2: the changes you asked for")).toBeInTheDocument();
  });
  it("explains a pause, and is not there when Mason waits for a person", () => {
    show(<ActivityPanel working={false} activity={{ done, waiting: "Waiting for CI." }} />);
    expect(screen.getByText("Waiting for CI.")).toBeInTheDocument();
    expect(screen.getByText("You do not need to do anything now.")).toBeInTheDocument();
    cleanup();
    show(<ActivityPanel working={false} activity={{ done }} />);
    expect(screen.queryByRole("region")).toBeNull();
  });
  it("still says that Mason works with an old engine", () => {
    show(<ActivityPanel working />);
    expect(screen.getByText("Mason is working")).toBeInTheDocument();
  });
});

describe("WorkTime", () => {
  it("counts on while a step runs and stands still when nothing runs", () => {
    const view = show(<WorkTime workMs={60_000} workingSince="2026-01-01T09:59:50Z" />);
    expect(screen.getByText("1m 10s")).toBeInTheDocument();
    act(() => void vi.advanceTimersByTime(5_000));
    expect(screen.getByText("1m 15s")).toBeInTheDocument();
    view.unmount();
    show(<WorkTime workMs={60_000} />);
    act(() => void vi.advanceTimersByTime(5_000));
    expect(screen.getByText("1m 00s")).toBeInTheDocument();
  });
  it("shows a dash when the engine gives no time", () => {
    show(<WorkTime />);
    expect(screen.getByText("-")).toBeInTheDocument();
  });
});
