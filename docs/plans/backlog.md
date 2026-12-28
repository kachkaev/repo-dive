# Backlog

Known-important items not yet done, in rough priority order.

Items here are changes worth making; [specs/06-open-questions.md](../specs/06-open-questions.md) holds the questions whose answers are not settled, and an item tends to move from there to here once one is.
The split is a soft one — several entries below still name two possible approaches.
[config-file.md](config-file.md) is a shipped design note kept for its reasoning rather than as a plan; the behavior it describes is documented in [specs/07-config.md](../specs/07-config.md).

## Product

- **README demo assets**: generate screenshots/report from a large public repo (e.g. facebook/react — a full scan takes hours, dominated by blame snapshots — ~1–2 h was measured back when survival sampled quarterly, so budget roughly 3× that at the monthly default; scan/index have been validated at that scale: 21.6k commits → 319k facts, index < 5 s).
- **Dashboard interactions**: time-range brush/filter; author/language filters; commit drill-down on chart hover.

## Engineering

- **Perf, next lever**: survival is the bottleneck.
  An incremental diff-based line-tracking algorithm (hercules-style burndown) would replace per-snapshot blame — more pressing since survival moved to monthly sampling, which triples the number of snapshots.
- **Windows**: untested end to end (paths, `open` command, worktrees).
- **Node support window**: three things disagree about which Node versions are supported — `engines` says `>=22.15.0`, `devEngines.runtime` pins one exact 22.x release, and CI tests exactly that one version.
  Renovate has 26 waiting on the dependency dashboard, with nothing to say which majors the project actually intends to support.
  Pick the range, then decide whether CI matrixes across it or keeps testing a single version and relies on `engines` to fail fast.

## Housekeeping

- **History scrub**: old commit `7c3dcb3` on GitHub still contains a since-removed local config file with a machine-specific path; fully purging cached/unreachable commits requires a GitHub Support request (owner's call).
- **cspell is a no-op in worktrees under `.claude/`**: `.gitignore` excludes `/.claude/`, agent worktrees are created at `.claude/worktrees/<name>/`, and `cspell.config.ts` sets `useGitignore: true` — so every file in such a worktree is inside an ignored path and cspell checks none of them.
  `pnpm lint:cspell` reports `Files checked: 0` and exits 1, which reads as a failing check while in fact proofreading nothing; typos then sail through local review and only surface in CI, which clones normally.
  Either drop `useGitignore` in favor of the explicit `ignorePaths` list that is already there, or keep worktrees outside the ignored directory.
- **Release smoke test**: CI and the release workflow both run `node dist/cli.js --help` from the build tree, which proves the bundle works but not that the published tarball contains it.
  `files` ships `dist/` only, so a packaging mistake would surface as a broken `npx repo-dive` rather than as a red check.
  `npm pack` followed by an install-and-run in a temp dir would close that gap cheaply.
