---
"repo-dive": patch
---

Apply the GitHub Action's scan time limit on Ubuntu 26.04 runners.
Their `timeout` comes from uutils, so the action ran the scan with no limit, and a long scan could hit the job's own timeout before the catalog cache was saved.
The action now uses GNU's `gnutimeout` where it is installed, so a scan that runs out of time stops cleanly and, with the cache on, its progress is kept for the next run.
