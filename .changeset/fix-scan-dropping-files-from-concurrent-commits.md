---
"repo-dive": patch
---

Fix `scan` dropping files from concurrently scanned commits.
On large repositories, `scan` could record far too few directives, TODOs, lines per language or dependencies for some commits, which show up as sharp dips in the charts.
To recount commits already in a catalog, run `repo-dive scan --force --collectors directives,todo-comments,languages,dependencies` and then `repo-dive index`; the per-blob cache was not affected, so this is quick.
