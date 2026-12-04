---
"repo-dive": patch
---

Lay out most-suppressed lint rules number first, with full rule names.
Each rule now reads as its count, its name and a thin bar beneath, so long names like `typescript/no-unsafe-declaration-merging` are no longer cut off.
More than ten rules flow into two columns on wider screens, and hovering a rule shows each linter's share.
