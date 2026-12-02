# CLI surface

_All commands below are implemented._

## Commands

```text
npx repo-dive            [--repo PATH] [--port N] [--no-open] [--ui effect|react]   # scan + index + dashboard
npx repo-dive scan       [--repo PATH] [--collectors a,b] [--sample POLICY] [--max-commits N] [--force]
npx repo-dive index      [--repo PATH]
npx repo-dive dashboard  [--repo PATH] [--port N] [--open] [--ui effect|react]
npx repo-dive status     [--repo PATH]
npx repo-dive collectors
npx repo-dive gc         [--repo PATH] [--unreachable] [--off-mainline] [--stale] [--collectors a,b] [--dry-run] [--yes]
npx repo-dive ignore     [--repo PATH] [--dry-run]
npx repo-dive report     [--repo PATH] [--out PATH] [--open] [--ui effect|react]
npx repo-dive query      [--repo PATH] [--json] "<sql>"
npx repo-dive mcp        [--repo PATH]
```

- **`scan`** — the map phase.
  Enumerates commits, decides which (commit, collector) pairs still need work, runs collectors and fills the catalog with raw snapshots.
  Safe to interrupt and re-run; shows progress and an ETA.
  Flags to scope work: `--collectors`, `--sample` (see [collectors](04-collectors.md)), `--max-commits`, plus `--force` to re-collect regardless of what the catalog already holds.
- **`index`** — the reduce phase.
  Normalizes raw snapshots into the SQLite cube.
  Fast and idempotent: every run rebuilds the cube from scratch, which is safe because raw data is the source of truth.
- **`status`** — inspects the catalog: how many commits each collector has collected out of the ones its sampling policy targets. The "where am I?" command for the multi-step workflow.
- **`gc`** — reclaims catalog space.
  Each flag names one kind of dead weight: `--unreachable` drops whole commit folders git can no longer reach; `--off-mainline` drops tree/worktree snapshots stored under commits that are reachable but on none of the lineages (see [collectors](04-collectors.md)) — `log` outputs are kept, since a commit's own metadata is a fact wherever the commit sits; `--stale` drops catalog outputs and blob-cache entries whose collector fingerprint no longer matches any registered collector.
  Run without flags it lists what it found and asks; `--dry-run` reports the same plan without touching anything.
- **`ignore`** — adds the catalog folder to every ignore file at the repository root (`.gitignore`, `.prettierignore`, `.dockerignore`, …) that needs it.
  The catalog hides itself from git with a nested `.gitignore`, but every other tool reads a single ignore file at the root, so without this the catalog becomes their input.
  Each file gets one line, written the way that file is written, and files whose tool learns about the catalog elsewhere are left alone — see [config](07-config.md#catalogcheckignorefiles).
  `scan`, `index` and `status` warn when an entry is missing and point here; `--dry-run` reports the same plan without writing.
  Only existing ignore files are amended — none is created — and a catalog configured to live outside the repository needs none of this.
- **`report`** — exports the dashboard as one self-contained HTML file (bundle + data inlined) for sharing and presentations.
- **`--ui`** — picks the dashboard that `dashboard`, `report` and the bare pipeline serve or export: `effect` (the default), built with [Effect UI](https://ui.effect.website/) in `dashboard-effect-ui/`, or `react` for the React dashboard it was ported from, which lives in `dashboard/`, reads the same `dashboard.json` and stays as a fallback.
||||||| 4d7fdad
- **`--ui`** — picks the dashboard that `dashboard`, `report` and the bare pipeline serve or export: `react` (the default), or `effect` for an experimental port to [Effect UI](https://github.com/Effect-TS/ui) that lives in `dashboard-effect-ui/` and reads the same `dashboard.json`.
- **`query`** — escape hatch: run a read-only SQL query against the cube and print rows (table or `--json`).
- **`mcp`** — serve the cube over the Model Context Protocol (stdio) with `schema` and `query` tools, so AI agents can explore a scanned repository.

Bare `repo-dive` with no subcommand runs `scan` + `index` + `dashboard` in sequence — the zero-config happy path.

## Conventions

- `--repo` defaults to the current directory; the repo root is resolved via `git rev-parse --show-toplevel`.
- All commands are non-interactive by default and safe to run in scripts; anything destructive (e.g. `--rebuild`) is explicit.
- Structured output (`--json`) for machine consumption where it makes sense.
- Exit code 0 on success, 1 on user-facing errors (not a repo, git missing), with messages on stderr.

## Implementation notes

- Commands are defined with `effect/cli` (`Command.make` + `Flag`), one file per command (`src/cli/*-command.ts`), mirroring the s20-wifi-setup bootstrap.
- Command handlers stay thin; the real logic lives in `src/cli/shared/` so it can be unit-tested without spawning the CLI.
