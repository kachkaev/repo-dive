---
"repo-dive": patch
---

Close the blob cache when `scan` ends, including on Ctrl+C or an error.
Such a scan no longer leaves `blob-cache.sqlite-wal` and `blob-cache.sqlite-shm` beside the cache, which could hold several megabytes.
The next scan that collects anything, or `repo-dive gc`, removes leftovers from earlier runs.
