---
"repo-dive": patch
---

Keep a commit's tree scan results when another commit clears the shared memo.
On large repositories, `scan` could occasionally report too few directives, TODOs, languages or dependencies for a commit, because another commit scanned at the same time emptied the in-memory memo it was still reading from.
