---
"repo-dive": patch
---

Correct the MCP schema's hint about sampled collectors.
It listed `languages.*`, which has facts at every commit by default; only `survival.*` is sampled.
