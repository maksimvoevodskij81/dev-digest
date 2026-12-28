import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import evalMessages from "../../../../../../../../messages/en/eval.json";

const { mutate } = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useFindingAction: () => ({ mutate, isPending: false }),
}));

import { FindingsPanel } from "./FindingsPanel";

afterEach(() => {
  cleanup();
  mutate.mockReset();
});

const FINDING = {
  id: "f1",
  severity: "CRITICAL",
  category: "security",
  title: "Hardcoded secret",
  file: "src/config.ts",
  start_line: 11,
  end_line: 11,
  rationale: "A secret is committed.",
  suggestion: null,
  confidence: 0.95,
  kind: "finding",
  review_id: "r1",
  accepted_at: null,
  dismissed_at: null,
} as unknown as FindingRecord;

describe("FindingsPanel shortcuts", () => {
  it.each(["metaKey", "ctrlKey", "altKey"])("leaves a and d with %s to the browser", (modifier) => {
    render(
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, eval: evalMessages }}>
        <FindingsPanel findings={[FINDING]} prId="pr1" />
      </NextIntlClientProvider>,
    );
    fireEvent.keyDown(window, { key: "a", [modifier]: true });
    fireEvent.keyDown(window, { key: "d", [modifier]: true });
    // select all and add bookmark never decide a finding
    expect(mutate).not.toHaveBeenCalled();

    fireEvent.keyDown(window, { key: "d" });
    // the plain key still dismisses the focused finding
    expect(mutate.mock.calls).toEqual([[{ findingId: "f1", action: "dismiss", prId: "pr1" }]]);
  });
});
