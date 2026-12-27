# Working on repo-dive

A map of the code for whoever is about to change it, person or agent.
What the tool does and why is in the [specs](docs/specs/README.md); how to use it is in the [README](README.md).

## How data flows

1.  **`scan`** ([`scan.ts`](src/cli/shared/scan.ts)) picks commits, runs collectors on them and writes each raw output to `.repo-dive/commits/<sha>/<collector>/output.json`.
    It is resumable: an output stays valid until the collector's fingerprint, made of its `version` and the config it depends on, changes.
    Collectors that read source files also re-run where a change of the file purpose rules changes which files are source.
1.  **`index`** ([`indexing.ts`](src/cli/shared/indexing.ts)) reads those outputs, turns them into facts with each collector's `normalize`, and writes two files to `.repo-dive/index/`: the SQLite cube (`metrics.sqlite`) and `dashboard.json`.
    It rebuilds both from scratch every time.
1.  **`dashboard`** and **`report`** serve or export a built dashboard that reads `dashboard.json`.
    **`query`** and **`mcp`** read the cube.

Running `repo-dive` without a command does all three steps, see [`cli.ts`](src/cli.ts).

## Where things are

- [`src/cli/<name>-command.ts`](src/cli): a command's flags; its logic is in the folder of the same name, or in `src/cli/shared/` when several commands need it.
- [`src/cli/shared/collectors/`](src/cli/shared/collectors): one file per collector, all with the [`Collector`](src/cli/shared/collectors/shared/types.ts) type.
- [`src/cli/shared/indexing/build-dashboard-data/`](src/cli/shared/indexing/build-dashboard-data): how facts become the series in `dashboard.json`.
- [`src/config.ts`](src/config.ts): the public `repo-dive/config` entry point, which analyzed repositories import; [`src/cli/shared/config.ts`](src/cli/shared/config.ts) loads and validates what they write.
- [`dashboard/`](dashboard/README.md): the default dashboard, in Effect UI.
  `dashboard-react/` is the fallback behind `--ui react`.
  Neither imports the other, so a change to one is made in both.
  [`tests/dashboard-copies.test.ts`](tests/dashboard-copies.test.ts) fails when files they keep identical drift apart.
- [`tests/`](tests): end-to-end tests that run the CLI on temporary repositories.
  Unit tests sit next to the code they test.

A file `foo.ts` owns the folder `foo/`, and `shared/` holds what several neighbors use.

## Common changes

### Change what a collector outputs

Bump its `version`, or repositories that are already scanned keep their old outputs.
The same goes for a change in a helper it collects with, such as a lockfile parser: bump every collector that uses it.
A change to `normalize` alone needs no bump, because `index` re-runs it every time.

To change which files count as source, by editing the built-in rules or the extensions in [`languages.ts`](src/cli/shared/languages.ts), bump `builtInRulesVersion` in [`built-in-rules.ts`](src/cli/shared/file-purposes/built-in-rules.ts) instead.

### Add a collector

1.  Write `src/cli/shared/collectors/<name>.ts` with a test; [`todo-comments.ts`](src/cli/shared/collectors/todo-comments.ts) is a small one to start from.
1.  List it in `builtInCollectors` in [`collectors.ts`](src/cli/shared/collectors.ts).
    Every command picks it up from there.
1.  Describe it in the README's list of collectors and in the [collectors spec](docs/specs/04-collectors.md).

### Show new data in the dashboards

1.  Build the series in `build-dashboard-data/` and return it from [`buildDashboardData`](src/cli/shared/indexing/build-dashboard-data.ts).
1.  Add the field to `src/data.ts` of both dashboards.
    `pnpm lint:tsc` fails when a dashboard expects something the CLI doesn't write.
    Nothing checks that the field is optional, but make it so: dashboards also open `dashboard.json` files written before it existed.
1.  Draw it in both dashboards.
    A new section also needs an entry in both lists of sections (`report-sections.ts` and `report-sections.tsx`), and its id in `chartIds` in [`src/config.ts`](src/config.ts), in `ChartId` in both `data.ts` files, and in the [config spec](docs/specs/07-config.md).

## Checking a change

```sh
pnpm build
pnpm test
pnpm lint
```

Build first: end-to-end tests that need `dist/` are skipped without it, and test an old build if it is stale.
`pnpm lint` includes type checking, where Effect's own warnings count as failures.

A change that users can see needs a [changeset](.agents/skills/pr-authoring/SKILL.md); a refactoring doesn't.

## Conventions

Each guide in [`.agents/skills/`](.agents/skills) covers one kind of change.
Read the matching one before you start:

- [Files and folders](.agents/skills/fractal-tree-file-structure/SKILL.md)
- [Effect code](.agents/skills/editing-effect-code/SKILL.md), for everything in `src/`
- [Dashboard UI](.agents/skills/editing-dashboard/SKILL.md), for both dashboards
- [React code](.agents/skills/editing-react/SKILL.md), for `dashboard-react/`
- [Markdown](.agents/skills/editing-markdown/SKILL.md)
- [Pull requests and changesets](.agents/skills/pr-authoring/SKILL.md)
