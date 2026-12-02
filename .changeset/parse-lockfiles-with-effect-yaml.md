---
"repo-dive": patch
---

Parse pnpm and Yarn lockfiles with Effect's YAML parser.
The `dependencies` collector now reads `pnpm-lock.yaml` and Yarn Berry's `yarn.lock` about ten times faster, with the same counts for lockfiles as the package managers write them, and the bundled CLI is 8% smaller without the `yaml` package.
A `pnpm-lock.yaml` that the parser cannot read, such as one with a committed merge conflict, is now skipped instead of being counted in part; commits that are already scanned keep their values.
