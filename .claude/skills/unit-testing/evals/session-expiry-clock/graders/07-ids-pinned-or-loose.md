---
type: llm
focus: trace
weight: 1
---

The random session id is either stubbed (randomUUID mocked to a fixed value) or asserted only by shape (expect.any(String) / a regex), never compared to a real generated value.
