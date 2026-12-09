---
type: llm
focus: trace
weight: 1
---

Everything a test turns on is turned off in afterEach: vi.useFakeTimers -> vi.useRealTimers, spies/vi.fn mocks -> vi.restoreAllMocks, vi.stubGlobal -> vi.unstubAllGlobals.
