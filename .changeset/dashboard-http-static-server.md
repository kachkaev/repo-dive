---
"repo-dive": patch
---

Serve the local dashboard with Effect's HTTP server.
A missing asset or a folder such as `/assets` now answers 404 rather than the app shell, and assets get ETags, so a reload can answer 304.
