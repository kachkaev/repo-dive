---
"repo-dive": patch
---

Serve the local dashboard with Effect's HTTP server.
A missing asset or a folder such as `/assets` now answers 404 rather than the app shell, which browser page loads of the dashboard's own routes still get; assets also get ETags, so a reload can answer 304.
