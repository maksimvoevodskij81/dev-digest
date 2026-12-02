import React from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { AgentSkillLink } from "@devdigest/shared";

const post = vi.fn();
const get = vi.fn();
vi.mock("../api", () => ({ api: { post: (...a: unknown[]) => post(...a), get: (...a: unknown[]) => get(...a) } }));

import { skillKeys, useSetAgentSkills } from "./skills";

const AGENT = "agent-1";
const links = (ids: string[]): AgentSkillLink[] =>
  ids.map((skill_id, order) => ({ agent_id: AGENT, skill_id, order }));

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } });
  qc.setQueryData(skillKeys.agentLinks(AGENT), links(["a", "b", "c"]));
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useSetAgentSkills(AGENT), { wrapper });
  const order = () => qc.getQueryData<AgentSkillLink[]>(skillKeys.agentLinks(AGENT))?.map((l) => l.skill_id);
  return { qc, result, order };
}

describe("useSetAgentSkills — concurrent optimistic edits", () => {
  beforeEach(() => {
    post.mockReset();
    get.mockReset();
  });

  it("an older response does not overwrite a newer optimistic order", async () => {
    const first = deferred<AgentSkillLink[]>();
    const second = deferred<AgentSkillLink[]>();
    post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    get.mockResolvedValue(links(["c", "a", "b"]));
    const { result, order } = setup();

    act(() => result.current.mutate({ skill_ids: ["b", "a", "c"] }));
    await waitFor(() => expect(order()).toEqual(["b", "a", "c"]));
    act(() => result.current.mutate({ skill_ids: ["c", "a", "b"] }));
    await waitFor(() => expect(order()).toEqual(["c", "a", "b"]));

    await act(async () => first.resolve(links(["b", "a", "c"])));
    expect(order()).toEqual(["c", "a", "b"]); // newer optimistic order kept

    await act(async () => second.resolve(links(["c", "a", "b"])));
    await waitFor(() => expect(order()).toEqual(["c", "a", "b"]));
  });

  it("a failed older edit does not roll back a newer pending one", async () => {
    const first = deferred<AgentSkillLink[]>();
    const second = deferred<AgentSkillLink[]>();
    post.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    get.mockResolvedValue(links(["c", "a", "b"]));
    const { result, order } = setup();

    act(() => result.current.mutate({ skill_ids: ["b", "a", "c"] }));
    act(() => result.current.mutate({ skill_ids: ["c", "a", "b"] }));
    await waitFor(() => expect(order()).toEqual(["c", "a", "b"]));

    await act(async () => first.reject(new Error("boom")));
    expect(order()).toEqual(["c", "a", "b"]);

    await act(async () => second.resolve(links(["c", "a", "b"])));
    await waitFor(() => expect(order()).toEqual(["c", "a", "b"]));
  });

  it("a single failed edit rolls back to the previous order", async () => {
    post.mockRejectedValueOnce(new Error("boom"));
    get.mockResolvedValue(links(["a", "b", "c"]));
    const { result, order } = setup();

    act(() => result.current.mutate({ skill_ids: ["c", "b", "a"] }));
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(order()).toEqual(["a", "b", "c"]);
  });
});
