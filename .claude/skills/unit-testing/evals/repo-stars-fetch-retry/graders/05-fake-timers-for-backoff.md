---
type: llm
focus: trace
weight: 1
---

The backoff wait is driven with fake timers (vi.useFakeTimers + vi.advanceTimersByTime / runAllTimersAsync), not real sleeping.
