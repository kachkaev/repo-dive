---
"repo-dive": patch
---

Parse pnpm and Yarn lockfiles with Effect's YAML parser.
The `dependencies` collector now reads `pnpm-lock.yaml` and Yarn Berry's `yarn.lock` about ten times faster and reports the same counts, and the bundled CLI is 8% smaller without the `yaml` package.
A lockfile that is not valid YAML, such as one with a committed merge conflict, is now skipped instead of being counted in part.
