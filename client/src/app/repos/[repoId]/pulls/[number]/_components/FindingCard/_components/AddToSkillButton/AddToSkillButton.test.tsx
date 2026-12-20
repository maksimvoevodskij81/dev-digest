import React from "react";
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClientProvider, QueryClient } from "@tanstack/react-query";
import messages from "../../../../../../../../../../messages/en/externalFindings.json";
import { AddToSkillButton } from "./AddToSkillButton";
import { appendToBody } from "./helpers";

const FID = "11111111-1111-4111-8111-111111111111";
const SKILLS = [
  { id: "s1", name: "Security", body: "Old body", version: 3, agent_count: 0 },
  { id: "s2", name: "Style", body: "Style body", version: 1, agent_count: 0 },
];
let skillList: typeof SKILLS = SKILLS;
let calls: { method: string; url: string; body?: string }[] = [];
let putStatus = 200;
let putCode: string | undefined;

beforeEach(() => {
  skillList = SKILLS;
  calls = [];
  putStatus = 200;
  putCode = undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      calls.push({ method, url, body: init?.body as string | undefined });
      const json = (data: unknown, status = 200) =>
        new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json" } });
      if (url.endsWith("/skill-draft")) {
        return json({ finding_id: FID, source: "copilot", text: "Draft text", change_note: "n" });
      }
      const one = url.match(/\/skills\/(s\d)$/);
      if (one && method === "PUT") {
        return putStatus === 200
          ? json({ ...SKILLS.find((s) => s.id === one[1]) })
          : json({ error: { message: "Save failed", code: putCode } }, putStatus);
      }
      if (one) return json(SKILLS.find((s) => s.id === one[1]));
      if (url.endsWith("/skills")) return json(skillList);
      return json({});
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const puts = () => calls.filter((c) => c.method === "PUT");

function renderButton(qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ externalFindings: messages }}>
        <AddToSkillButton findingId={FID} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

const open = () => fireEvent.click(screen.getByRole("button", { name: messages.addToSkill.button }));

describe("appendToBody", () => {
  it("joins with a blank line and handles an empty body", () => {
    // body and text are separated by one empty line
    expect(appendToBody("A", "B")).toBe("A\n\nB");
    // an empty body gives just the text
    expect(appendToBody("", "B")).toBe("B");
  });
});

describe("AddToSkillButton", () => {
  it("shows the draft and sends no PUT until Save", async () => {
    renderButton();
    open();
    // the draft text is visible in a labelled textarea
    const ta = await screen.findByLabelText(messages.addToSkill.draftLabel);
    await waitFor(() => expect((ta as HTMLTextAreaElement).value).toBe("Draft text"));
    // the skill select has a label
    expect(screen.getByLabelText(messages.addToSkill.skillLabel)).toBeInTheDocument();
    // nothing was written yet
    expect(puts()).toHaveLength(0);
  });

  it("Save sends one PUT with the edited text appended and from_finding", async () => {
    renderButton();
    open();
    const ta = (await screen.findByLabelText(messages.addToSkill.draftLabel)) as HTMLTextAreaElement;
    await waitFor(() => expect(ta.value).toBe("Draft text"));
    fireEvent.change(ta, { target: { value: "Edited text" } });
    const save = screen.getByRole("button", { name: messages.addToSkill.save });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(puts()).toHaveLength(1));
    // one PUT to the chosen skill, body = old body + blank line + edited text
    expect(puts()[0]!.url).toMatch(/\/skills\/s1$/);
    expect(JSON.parse(puts()[0]!.body!)).toEqual({
      body: "Old body\n\nEdited text",
      from_finding: { finding_id: FID },
      expected_version: 3,
    });
    // the modal closes after a successful save
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("Cancel sends no request to the skills API and closes", async () => {
    renderButton();
    open();
    await screen.findByLabelText(messages.addToSkill.draftLabel);
    fireEvent.click(screen.getByRole("button", { name: messages.addToSkill.cancel }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(puts()).toHaveLength(0);
  });

  it("with zero skills shows the message and link, and no select", async () => {
    skillList = [];
    renderButton();
    open();
    expect(await screen.findByText(messages.addToSkill.createSkillFirst)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: messages.addToSkill.createSkillLink })).toHaveAttribute("href", "/skills");
    expect(screen.queryByRole("combobox")).toBeNull();
  });

  it("shows a save error with role=alert", async () => {
    putStatus = 500;
    renderButton();
    open();
    const ta = (await screen.findByLabelText(messages.addToSkill.draftLabel)) as HTMLTextAreaElement;
    await waitFor(() => expect(ta.value).toBe("Draft text"));
    const save = screen.getByRole("button", { name: messages.addToSkill.save });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    // the error is announced to assistive tech
    expect(await screen.findByRole("alert")).toBeInTheDocument();
  });

  it("after Save the finding links are refetched so the skill-note chip can appear", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    // a finding links query as the Findings tab holds it: ["reviews", prId, "links"]
    qc.setQueryData(["reviews", "pr1", "links"], {});
    renderButton(qc);
    open();
    const ta = (await screen.findByLabelText(messages.addToSkill.draftLabel)) as HTMLTextAreaElement;
    await waitFor(() => expect(ta.value).toBe("Draft text"));
    const save = screen.getByRole("button", { name: messages.addToSkill.save });
    await waitFor(() => expect(save).toBeEnabled());
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // the links query was marked stale by the save
    expect(qc.getQueryState(["reviews", "pr1", "links"])?.isInvalidated).toBe(true);
  });

  it("on 409 shows the reload message, refetches the skill and keeps the modal open", async () => {
    putStatus = 409;
    putCode = "skill_version_conflict";
    renderButton();
    open();
    const ta = (await screen.findByLabelText(messages.addToSkill.draftLabel)) as HTMLTextAreaElement;
    await waitFor(() => expect(ta.value).toBe("Draft text"));
    const save = screen.getByRole("button", { name: messages.addToSkill.save });
    await waitFor(() => expect(save).toBeEnabled());
    const skillGets = () => calls.filter((c) => c.method === "GET" && /\/skills\/s1$/.test(c.url)).length;
    const before = skillGets();
    fireEvent.click(save);
    // a clear message, not the raw server text
    expect(await screen.findByText(messages.addToSkill.versionConflict)).toBeInTheDocument();
    // the skill was loaded again, and the dialog is still open with the text kept
    await waitFor(() => expect(skillGets()).toBeGreaterThan(before));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(ta.value).toBe("Draft text");
  });
});
