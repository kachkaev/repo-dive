---
"repo-dive": patch
---

Color the most-suppressed lint rules by the linter that silenced them.
Each bar now splits into eslint and oxlint parts, in the same colors as the "Loose ends" chart, so a rule silenced mostly through `oxlint-disable` comments no longer reads as an eslint one.
Re-run `repo-dive index` to see the split; no re-scan needed.
