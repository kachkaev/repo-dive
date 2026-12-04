---
"repo-dive": patch
---

Share one tree listing per commit and skip empty per-file results.
`scan` now lists each commit's tree once for all tree collectors instead of once per collector, and leaves files with no directives or TODOs out of the per-commit merge, which makes scans of large repositories several times faster.
