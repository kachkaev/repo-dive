---
"repo-dive": patch
---

Close the blob cache when `scan` ends, including on Ctrl+C.
An interrupted scan no longer leaves `blob-cache.sqlite-wal` and `blob-cache.sqlite-shm` beside the cache, which could hold several megabytes.
Leftovers from earlier runs are folded back into the cache file and removed by the next scan.
