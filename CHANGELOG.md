# repo-dive

## 0.22.3

### Patch Changes

- [#462](https://github.com/kachkaev/repo-dive/pull/462) [`be55184`](https://github.com/kachkaev/repo-dive/commit/be55184c9bd4525e89dc70ac021249e8443e5722) - Apply the GitHub Action's scan time limit on Ubuntu 26.04 runners. Their `timeout` comes from uutils, so the action ran the scan with no limit, and a long scan could hit the job's own timeout before the catalog cache was saved. The action now uses GNU's `gnutimeout` where it is installed, so a scan that runs out of time stops cleanly and, with the cache on, its progress is kept for the next run.

- [#445](https://github.com/kachkaev/repo-dive/pull/445) [`45fb10e`](https://github.com/kachkaev/repo-dive/commit/45fb10e15f41d22116ccdf53544607283403681f) - Serve the local dashboard with Effect's HTTP server. A missing asset or a folder such as `/assets` now answers 404 rather than the app shell, and assets get ETags, so a reload can answer 304.

- [#442](https://github.com/kachkaev/repo-dive/pull/442) [`88974f4`](https://github.com/kachkaev/repo-dive/commit/88974f403bec363c340cfed5f516008bbdba01ee) - Report file-system failures with their reason and path. A catalog, index, ignore-file or report file that cannot be read or written now fails with, for example, `PermissionDenied: FileSystem.writeFile (/path/to/file)` rather than a message starting `An error occurred in Effect.tryPromise`; a failure with no specific reason, such as a full disk, still includes the system's explanation. A catalog file that is not valid JSON now names itself. The dashboard server also no longer crashes on a request for a folder or for a malformed URL such as `//`.

- [#516](https://github.com/kachkaev/repo-dive/pull/516) [`81cd6a7`](https://github.com/kachkaev/repo-dive/commit/81cd6a774b37edcf391ce2aee3476884ffeb38df) - Correct the MCP schema's hint about sampled collectors. It listed `languages.*`, which has facts at every commit by default; only `survival.*` is sampled.

## 0.22.2

### Patch Changes

- [#431](https://github.com/kachkaev/repo-dive/pull/431) [`fc2e614`](https://github.com/kachkaev/repo-dive/commit/fc2e6140c2495cc8f3d02e790573a7e847daa8a2) - Close the blob cache when `scan` ends, including on Ctrl+C or an error. Such a scan no longer leaves `blob-cache.sqlite-wal` and `blob-cache.sqlite-shm` beside the cache, which could hold several megabytes. The next scan that collects anything, or `repo-dive gc`, removes leftovers from earlier runs.

- [#427](https://github.com/kachkaev/repo-dive/pull/427) [`db4c326`](https://github.com/kachkaev/repo-dive/commit/db4c326a935ab2a6939ce7bc70ebc18095f5f524) - Color the most-suppressed lint rules by the linter that silenced them. Each bar now splits into eslint and oxlint parts, in the same colors as the "Loose ends" chart, so a rule silenced mostly through `oxlint-disable` comments no longer reads as an eslint one. Re-run `repo-dive index` to see the split; no re-scan needed.

- [#433](https://github.com/kachkaev/repo-dive/pull/433) [`d856d6e`](https://github.com/kachkaev/repo-dive/commit/d856d6eea4a35b0353d500ed5e0c4f17913142ff) - Ship the default Effect UI dashboard's build in `dist/dashboard/` and the React fallback's in `dist/dashboard-react/`. They used to be in `dist/dashboard-effect-ui/` and `dist/dashboard/` respectively, so `dist/dashboard/` now holds the Effect UI build rather than the React one. This matters only if you copy a build out of the package by hand, for example onto static hosting next to a `dashboard.json`: take the React one from `dist/dashboard-react/`.

- [#430](https://github.com/kachkaev/repo-dive/pull/430) [`87111db`](https://github.com/kachkaev/repo-dive/commit/87111dbc3f90233161c5a9a384d868478560239a) - Fix `scan` dropping files from concurrently scanned commits. On large repositories, `scan` could record far too few directives, TODOs, lines per language or dependencies for some commits, which show up as sharp dips in the charts. To recount commits already in a catalog, run `repo-dive scan --force --collectors directives,todo-comments,languages,dependencies` and then `repo-dive index`; the per-blob cache was not affected, so this is quick.

- [#428](https://github.com/kachkaev/repo-dive/pull/428) [`3b8caf1`](https://github.com/kachkaev/repo-dive/commit/3b8caf129522f1c4376d9992fbd908399cc5fe39) - Lay out most-suppressed lint rules number first, with full rule names. Each rule now reads as its count, its name and a thin bar beneath, so long names like `typescript/no-unsafe-declaration-merging` are no longer cut off. More than ten rules flow into two columns on wider screens, and hovering a rule shows each linter's share.

- [#426](https://github.com/kachkaev/repo-dive/pull/426) [`95818d0`](https://github.com/kachkaev/repo-dive/commit/95818d00f60c5dfde2df5529a05fcf98ee28a061) Thanks [@jpowersdev](https://github.com/jpowersdev)! - Share one tree listing per commit and skip empty per-file results. `scan` now lists each commit's tree once for all tree collectors instead of once per collector, and leaves files with no directives or TODOs out of the per-commit merge, which makes scans of large repositories several times faster.

## 0.22.1

### Patch Changes

- [#423](https://github.com/kachkaev/repo-dive/pull/423) [`fa2c164`](https://github.com/kachkaev/repo-dive/commit/fa2c1642a8384bce3c6d46561dab18bdafc88d5f) - Link to dashboard sections with anchors on their headings. Hovering a heading shows a `#` in the margin (always visible on touch screens) that links to it, e.g. `…/#commits-per-month`, using the chart ids that `charts.annotations` takes. Opening such a link scrolls to the section once it renders, leaving the end of the previous section in view, and in-page jumps scroll smoothly unless reduced motion is on.

## 0.22.0

### Minor Changes

- [#420](https://github.com/kachkaev/repo-dive/pull/420) [`a7590b5`](https://github.com/kachkaev/repo-dive/commit/a7590b579da55c510be53e4162c1c52d3591511a) - Make the Effect UI dashboard the default. `repo-dive`, `repo-dive dashboard` and `repo-dive report` now serve and export the dashboard built with [Effect UI](https://ui.effect.website/), which replicates the React one. The React dashboard stays as a fallback: pass `--ui react`, or `ui: react` to the GitHub Action, whose `ui` input now defaults to whatever the installed version does. A workflow that pins the action to a ref from before this release and sets `ui: react` needs to move the ref to `@main` or `@v0.22.0` to keep React.

### Patch Changes

- [#421](https://github.com/kachkaev/repo-dive/pull/421) [`b561e2a`](https://github.com/kachkaev/repo-dive/commit/b561e2a130d173bf192c746781394a7e43d71c34) - Parse pnpm and Yarn lockfiles with Effect's YAML parser. The `dependencies` collector now reads `pnpm-lock.yaml` and Yarn Berry's `yarn.lock` about ten times faster, with the same counts for lockfiles as the package managers write them, and the bundled CLI is 8% smaller without the `yaml` package. A `pnpm-lock.yaml` that the parser cannot read, such as one with a committed merge conflict, is now skipped instead of being counted in part; commits that are already scanned keep their values.

- [#419](https://github.com/kachkaev/repo-dive/pull/419) [`33327b5`](https://github.com/kachkaev/repo-dive/commit/33327b5f009cdd0efdd27d38d6f7b34f1ea16ee1) - Upgrade to Effect 4.2. The CLI and the Effect UI dashboard are now built with `effect@4.2.0`, which ships Effect UI as `effect/ui`, so the dashboard no longer depends on pre-release snapshots of `@effect/ui`.

## 0.21.1

### Patch Changes

- [#414](https://github.com/kachkaev/repo-dive/pull/414) [`e03549b`](https://github.com/kachkaev/repo-dive/commit/e03549bc53760609b684b1a31c7adfdaa9e96972) - Update Effect UI in the experimental `--ui effect` dashboard to its latest snapshot. Its tooltips now stay open while the pointer crosses to the card, a touch tap no longer counts as hover, and Escape closes a range select from its trigger.

## 0.21.0

### Minor Changes

- [#399](https://github.com/kachkaev/repo-dive/pull/399) [`de28460`](https://github.com/kachkaev/repo-dive/commit/de2846042863b2ae4ed1e068631b5995bce2cc5c) - Add an experimental Effect UI dashboard, opted into with `--ui effect`. It is a port of the React dashboard to [Effect UI](https://github.com/Effect-TS/ui) that reads the same `dashboard.json` and aims to match it exactly, chart for chart and interaction for interaction. The flag works on the bare pipeline, `dashboard` and `report`, and the GitHub Action takes it as its `ui` input. React stays the default while the port is experimental.

## 0.20.1

### Patch Changes

- [#379](https://github.com/kachkaev/repo-dive/pull/379) [`268dff9`](https://github.com/kachkaev/repo-dive/commit/268dff96291e663e0b22060ca4e1b5f724585474) - Snap chart hover to the first and last points at the edges. Hovering just past either end of a time chart used to read "No data", e.g. `2026-11-17 · Tuesday · No data` on a report made on Monday, or `Dec 2026 · No data` in commits per month. The edges now show the first or last point, while genuine gaps, such as the dependencies chart before the first lockfile, still read "No data".

## 0.20.0

### Minor Changes

- [#364](https://github.com/kachkaev/repo-dive/pull/364) [`f0335e3`](https://github.com/kachkaev/repo-dive/commit/f0335e3cb0887db6e0a390decf081534fddf365d) - Give the language, purpose and contributor splits their own colors, so switching the split no longer leaves the top band the same blue. Languages now wear fixed colors based on GitHub's language colors (TypeScript blue, JavaScript yellow, Go cyan…), the same in every report. Purposes have their own fixed set (Production wine, Tests green, Docs lavender…), and humans are now teal on every chart, with the top contributor in the human color. `contributors.maxInCharts` now defaults to `8` instead of `10`. The year shading fades the oldest years less, and folds years older than seven into a single band.

### Patch Changes

- [#363](https://github.com/kachkaev/repo-dive/pull/363) [`30e6d62`](https://github.com/kachkaev/repo-dive/commit/30e6d6207b21353b67ba906b508a8e7c5ea4ac1e) - Show the by-purpose split before the by-contributor split in the lines and files charts. The split control now reads `by language · by purpose · by contributor · all lines`.

- [#352](https://github.com/kachkaev/repo-dive/pull/352) [`e3575b8`](https://github.com/kachkaev/repo-dive/commit/e3575b81abe0b185af37680bdcdc32c51ec0b018) - Report what `scan` is still running when it goes quiet. After 30 seconds without output, it now prints a line such as `Scanned 24677/24678 commits, still running: survival on 1a2b3c4d5e (2m 30s)…` instead of appearing frozen, and it always finishes the counter with a final `Scanned 24678/24678 commits` line.

## 0.19.0

### Minor Changes

- [#349](https://github.com/kachkaev/repo-dive/pull/349) [`3629604`](https://github.com/kachkaev/repo-dive/commit/3629604592d7e04728c5128621ae3a4f83e6d538) - Add a by-purpose split to the lines and files charts. Files now sort by path into Production, Tests, Docs, Examples, Tooling, AI instructions, Test data, Assets, Generated & vendored and Other, and the new `filePurposes` config adds rules, typed custom purposes or a clean slate with `skipBuiltInRules`. "Number of files" now counts every file git tracks, while "Lines of code" counts the first six purposes, so effect's `Generated.ts` no longer counts while Perl, Scala, Dart and several other languages now do. Existing catalogs need one `repo-dive scan`, which blames the sampled commits again.

## 0.18.4

### Patch Changes

- [#341](https://github.com/kachkaev/repo-dive/pull/341) [`a3c82c3`](https://github.com/kachkaev/repo-dive/commit/a3c82c3da06db80a8d74ad72fc5c530464ea557c) - Add Shown and Total rows to the chart hover card. Split area charts such as lines and files now close their hover card with a Total row, plus a Shown row with its share while the legend hides some categories, e.g. `Shown 488k 81%` above `Total 599k`. The single-stack variant's row now reads "All lines" / "All files", matching the split control.

## 0.18.3

### Patch Changes

- [#325](https://github.com/kachkaev/repo-dive/pull/325) [`50a956a`](https://github.com/kachkaev/repo-dive/commit/50a956af546fc39551e567b885cae6cf4f812856) - Soften year shading for short histories. Each year of age now fades a shade by at most 25%, so in a two-year repository the older year reads as a softer shade of the same color instead of nearly blending into the background. Histories of four years or more look the same as before.

## 0.18.2

### Patch Changes

- [#323](https://github.com/kachkaev/repo-dive/pull/323) [`c9eec71`](https://github.com/kachkaev/repo-dive/commit/c9eec710ecba3ae2f6bacbaeddd14f3dee1f5a9e) - Align the churn chart's hover with the other time charts and square off the seams inside stacked bars. Hovering a month in "Churn per month" now draws the dashed crosshair and a swatch-style card instead of dimming every other bar. Stacked bars round only their top and bottom ends, so segments no longer look notched where they meet.

## 0.18.1

### Patch Changes

- [#312](https://github.com/kachkaev/repo-dive/pull/312) [`f91d9ef`](https://github.com/kachkaev/repo-dive/commit/f91d9efde9a0c6a42d1d26fa0ea75e51c1e03383) - Align the churn chart's axes with the other charts. Its x axis line now runs the full plot width instead of stopping half a bar short of each edge, and its zero baseline uses the same faint gray as every other chart's x axis.

- [#311](https://github.com/kachkaev/repo-dive/pull/311) [`a864787`](https://github.com/kachkaev/repo-dive/commit/a8647875606736d7c72fd9e95bac9be8b7b9c616) - Apply `.mailmap` to survival and co-author identities. Commit authors have gone through `.mailmap` since 0.18.0, but a person it maps could still appear under their old address in surviving files split by contributor, in line survival snapshots collected before the `.mailmap`, or as an extra contributor when credited in a `Co-authored-by:` trailer. `repo-dive index` now maps these through the current `.mailmap` as well, so re-running it is enough.

## 0.18.0

### Minor Changes

- [#299](https://github.com/kachkaev/repo-dive/pull/299) [`19bdfc6`](https://github.com/kachkaev/repo-dive/commit/19bdfc6ec230e745e026135a091de8120008c6f7) - Fold a contributor's identities using the repository's `.mailmap` and links GitHub makes certain. Commit authors are now read through `.mailmap`, the way `git blame` already credited surviving lines, and two noreply addresses of one GitHub account — or a single-word name matching a noreply handle in the history — become one contributor without an alias group. In a repository with a `.mailmap`, alias groups match the mapped addresses, so a group listing only a pre-mailmap one needs the mapped one too. Re-run `repo-dive index` to see it — no re-scan needed.

### Patch Changes

- [#302](https://github.com/kachkaev/repo-dive/pull/302) [`b2a3325`](https://github.com/kachkaev/repo-dive/commit/b2a3325f410acd97fc74623c1cce2b65870bf8c7) - Keep commits made around midnight in the commit calendar. Commits fall on their author's local day, which at the edges of the history can be a day past the report's UTC date or a day before the first commit's own date. Such a day used to read "After this report was generated" or "Before the first commit", leaving its commits out of the calendar's totals and the contributors chart's ranges.

- [#297](https://github.com/kachkaev/repo-dive/pull/297) [`6ee74f1`](https://github.com/kachkaev/repo-dive/commit/6ee74f1ccb2c046d1e821dd0bf21adeb39a4f4da) - Fix the commit calendar subtitle to name the author's date. Since 0.9.0 it said days were bucketed by the committer's local date, but the calendar has always counted each commit on the day it was written, in the author's timezone, so the counts are unchanged.

## 0.17.0

### Minor Changes

- [#294](https://github.com/kachkaev/repo-dive/pull/294) [`f04f89d`](https://github.com/kachkaev/repo-dive/commit/f04f89dca205c7fb70576ac4695eaf0f68e2e4c9) - Add a time range select to the contributors chart. Like the commit calendar, the chart can now be narrowed to the last 12 months, this year, the last 5 years or a single year, and it ranks contributors by what they did in that range. `dashboard.json` now lists every contributor and points each commit row at its author and cross-kind co-authors, in place of the per-contributor totals and the commit rows' `author` email. Run `repo-dive index` again to get the select on an existing catalog.

- [#293](https://github.com/kachkaev/repo-dive/pull/293) [`0833d72`](https://github.com/kachkaev/repo-dive/commit/0833d72e089c71302c9b7cd18c062e6157f7186a) - Count `oxlint-disable` comments alongside `eslint-disable` ones. The directives collector now tallies `oxlint-disable`, `oxlint-disable-next-line`, `oxlint-disable-line` and `oxlint-enable` too, and the dashboard's "Loose ends" chart gains an "oxlint disables" line wherever a repo has any. The `directives.eslint` metric is now `directives.lint` with a `linter` category (`eslint` or `oxlint`), and `directives.eslintBlockCoveredLines` is now `directives.lintBlockCoveredLines`, also split by `linter`; update any `query` that names them. The next `scan` re-collects directives across the whole history to pick up oxlint comments.

## 0.16.4

### Patch Changes

- [#291](https://github.com/kachkaev/repo-dive/pull/291) [`6a8985e`](https://github.com/kachkaev/repo-dive/commit/6a8985e92d13c1fadf32f2e13c1483aba544fa56) - Show scan time estimates over a minute in whole minutes. Progress lines now read `Scanned 3000/24276 commits (190/s, ~1m left)…` instead of `~1m 52s left`; seconds appear only in the last minute.

- [#290](https://github.com/kachkaev/repo-dive/pull/290) [`0998c7a`](https://github.com/kachkaev/repo-dive/commit/0998c7a1c0edc5cb6cdf47c32c4ee5894c372013) - Recover from half-written catalog files. A scan cut short, or a copy of the catalog taken while one ran (such as a CI cache save), could leave a truncated file behind that failed every later `scan` with "An error occurred in Effect.tryPromise". Catalog files are now written atomically, `scan` collects a commit again when its record of a past run does not parse, and `index` skips outputs that are missing or cut off. Errors like that one now also name their cause, e.g. "Unexpected end of JSON input".

## 0.16.3

### Patch Changes

- [#280](https://github.com/kachkaev/repo-dive/pull/280) [`239182c`](https://github.com/kachkaev/repo-dive/commit/239182c1ac2a1c9a31a2fc996230be7d7e2df27c) - Keep chart time axes no more granular than their data. On a repo a few months old, "Commits per month" and "Churn per month" now label their bars `Jul 2026 · Aug · Sep · Oct` instead of weekly dates, and the per-commit charts never tick finer than a day.

## 0.16.2

### Patch Changes

- [#264](https://github.com/kachkaev/repo-dive/pull/264) [`c47d48a`](https://github.com/kachkaev/repo-dive/commit/c47d48a3c6a5c252ac18a1c9c8b2134bee0afd56) - Stop `repo-dive ignore` from copying a banner's row of hashes into the catalog heading. An ignore file that opens with a `###########################` banner and uses `##` headings now gets `## repo-dive catalog`, not the whole row followed by the title.

- [#260](https://github.com/kachkaev/repo-dive/pull/260) [`0049207`](https://github.com/kachkaev/repo-dive/commit/00492072f117eebde485ca7e8ffaa0b119503f68) - Upgrade Effect to the stable 4.0.0 release. The CLI was previously built on a 4.0 release candidate; commands and flags work as before.

## 0.16.1

### Patch Changes

- [#220](https://github.com/kachkaev/repo-dive/pull/220) [`db4215e`](https://github.com/kachkaev/repo-dive/commit/db4215e5935b828b75729920051942ee161fc6bc) - Fix hover card lag on dense charts. The crosshair and hover card of the time-series charts now sit on their own compositor layers, so moving the cursor over a chart with thousands of data points (e.g. lines of code by language in a repo with many commits) no longer redraws every stacked area on each mouse move.

## 0.16.0

### Minor Changes

- [#206](https://github.com/kachkaev/repo-dive/pull/206) [`791fbf1`](https://github.com/kachkaev/repo-dive/commit/791fbf17a9f20794a39506818f3891fa8398679f) - Let legend items hide and isolate series in the lines-of-code, dependency and loose-ends charts. Click a legend item to take its series out of the stack (the item stays in place, crossed out) and click again to bring it back; alt/option-click an item to show only that series, or to show everything again when nothing else is showing. The axes stay put and the hover card keeps reporting every series, so hiding a category that spiked lets the slopes of the others be read against the same scale.

- [#169](https://github.com/kachkaev/repo-dive/pull/169) [`20cfa8a`](https://github.com/kachkaev/repo-dive/commit/20cfa8a958063ec7f40e97ac65b72c167d428463) - Add a "Number of files" chart under "Lines of code", mirroring its splits: by language, by contributor and all files, with age shading and percentage mode. The two charts share one color scale, so a language or contributor keeps the same color in both. The contributor split and age shading come from a new `file-survival` collector that attributes each living file to the commit that created it (renames followed, sampled monthly like `survival`); a file keeps its creator and creation cohort through later edits, until it is deleted. The flat by-language variant is derived from file counts the `languages` collector already records, so existing catalogs show it after a plain `repo-dive index`; run `repo-dive scan` to collect the survival-based variants. The new section accepts annotations under the `number-of-files` chart id.

### Patch Changes

- [#204](https://github.com/kachkaev/repo-dive/pull/204) [`fabc9fe`](https://github.com/kachkaev/repo-dive/commit/fabc9fe826164fdcf277906d9fff46c94401f188) - Fix the tooltip reading "No data" over the outer halves of a bar chart's first and last bars. Bars are centred on their point, so those edge pixels fell just outside the data's own time span and were treated as a gap.

## 0.15.2

### Patch Changes

- [#195](https://github.com/kachkaev/repo-dive/pull/195) [`fb3dd89`](https://github.com/kachkaev/repo-dive/commit/fb3dd890a5e453769feadc59c0b999bd462d3348) - Resolve a config's `repo-dive/config` import in repositories without `node_modules`. Every command used to exit with `Cannot find package 'repo-dive'` when the analyzed repository was a bare clone tracking a `repo-dive.config.ts` that imports `defineConfig` — the shape the GitHub Action and the "Analyzing a different repository" recipe produce. The import now falls back to the repo-dive installation running the command whenever the repository cannot resolve it itself. Node 22.15 or newer is now required, up from 22.13.

## 0.15.1

### Patch Changes

- [#167](https://github.com/kachkaev/repo-dive/pull/167) [`188a1a9`](https://github.com/kachkaev/repo-dive/commit/188a1a99a14daa03633ca4503e455a6167accf30) - Stop classifying humans as AI agents when their name or employer merely contains an agent word. Agent products are now recognized by the whole-word name they sign with (`Sam Devine` is no longer Devin, `Kai Haider` is not aider), Claude and Devin additionally need the agent/model word agents append (`Claude Opus 4.5`, `Devin AI`), and on the email side only agent-specific mailboxes count — `alice@openai.com` marks an employee, not an agent. Existing catalogs pick the corrected kinds up on their next `index` run — kinds are derived at index time, so no re-scan is needed.

## 0.15.0

### Minor Changes

- [#163](https://github.com/kachkaev/repo-dive/pull/163) [`10e84d2`](https://github.com/kachkaev/repo-dive/commit/10e84d276421a5aed90c075fbb024fef8d4355ba) - Sum every history absorbed by a founding graft into the tree timelines. A migration-assembled repository used to chart only one predecessor's states before the graft, so the commit calendar stayed busy through years the tree charts could barely see; now each absorbed history is a lineage contributing to the summed series from its own first commit until the assembly that absorbed it completes — effect's pre-2024 lines-of-code timeline now counts all eight absorbed repositories, meeting the post-assembly total exactly at the boundary. Sampling policies apply per lineage, so a monthly collector keeps one snapshot per month of each parallel pre-migration history. Re-run `scan` and `index` on an existing catalog to collect and compose the newly covered commits.

- [#162](https://github.com/kachkaev/repo-dive/pull/162) [`c152a62`](https://github.com/kachkaev/repo-dive/commit/c152a629895a19705388ba5a737d1c0ded975302) - Add per-chart Markdown annotations via `charts.annotations` in the config. Each note is keyed by a chart section's stable id (e.g. `"lines-of-code"`) and rendered in a callout between that chart's heading and the chart itself — for explaining oddities the data alone cannot, like a history migration that makes a timeline sparse. Markdown is limited to paragraphs, `-` lists, bold, italics, inline code and links. An unknown chart id fails `index` with the list of known ids, so a typo cannot silently drop a note.

- [#160](https://github.com/kachkaev/repo-dive/pull/160) [`6809849`](https://github.com/kachkaev/repo-dive/commit/68098490d6992fb8aaf01b7681a4b45e701ff453) - Add the contributor-kind filter to the commits-per-month and churn-per-month charts.

  The `all | humans | AI agents | bots` control the commit calendar and the contributor bars already carry now also sits above the two monthly charts, so a repo where bots do most of the committing can be read one kind at a time — each chart rescales to whatever the selected kind did. Narrowing to humans keeps the AI-assisted split, and the percentage option stays in place but is disabled while a single-kind view leaves one series.

### Patch Changes

- [#158](https://github.com/kachkaev/repo-dive/pull/158) [`4d0eaf0`](https://github.com/kachkaev/repo-dive/commit/4d0eaf049cdac752e8e9d55e9342073294586589) - Offer the commit calendar's multi-year ranges in steps of five.

  "Last 3 years" is gone and "Last 10 years", "Last 15 years" and so on now follow "Last 5 years", each appearing once the repo has a calendar year to hide outside it. A repo spanning up to seven calendar years also opens on its whole history rather than the newest five.

- [#164](https://github.com/kachkaev/repo-dive/pull/164) [`ce97b05`](https://github.com/kachkaev/repo-dive/commit/ce97b053879ada2aad341345f019007421de82c0) - Drop the "Loose ends" chart's eslint and TypeScript lines from repos that have neither.

  Outside the JS/TS ecosystem those two families cannot exist, so a Python or Go repo drew them as flat zeros beside its TODO comments — a line inviting a reading of the tree it could never support. Each now earns its place only once some commit has actually held one, and the subtitle names just the families on show, much as the dependency charts wait for a lockfile. TODO-style comments are scanned in every source file whatever the language, so that line always draws.

  A chart whose values never leave single digits also no longer repeats itself along the value axis (`0 · 0 · 1 · 1`).

- [#161](https://github.com/kachkaev/repo-dive/pull/161) [`edb8dc8`](https://github.com/kachkaev/repo-dive/commit/edb8dc873ebbabb985018e8cd21e40de6b9d40dd) - Skip a migration's assembly commits when sampling tree snapshots. When the mainline extends across a founding graft, the fresh root and the founding merge run hold half-assembled workspaces (effect's "workspace skeleton" is a near-empty tree that the next eight merges fill one repository at a time), which drew a crash-to-zero spike at the graft boundary. Those commits now leave the mainline, so the timeline steps from the absorbed history's tip straight to the first post-assembly commit. Re-run `scan` and `index` (or `gc`) on an existing catalog to drop the already collected assembly snapshots from the cube.

## 0.14.0

### Minor Changes

- [#153](https://github.com/kachkaev/repo-dive/pull/153) [`09549a6`](https://github.com/kachkaev/repo-dive/commit/09549a62d30883c392d5ec810f391ab2e966cb13) - Extend tree snapshots backwards across founding history grafts. Snapshot collectors (lines of code, dependencies, file types, loose ends, survival) used to stop at HEAD's first-parent root, so a repository assembled by a migration — effect's monorepo starts at a December 2023 "workspace skeleton" that merges in the absorbed histories — lost every earlier state and its timelines began years after the project did. The scanned mainline now recognizes that founding-graft signature and continues into the absorbed history reaching back furthest, so those charts cover the project's previous life too. Re-run `scan` and `index` on an existing catalog to backfill the newly covered commits.

### Patch Changes

- [#157](https://github.com/kachkaev/repo-dive/pull/157) [`6cab897`](https://github.com/kachkaev/repo-dive/commit/6cab8977860ff9fbef4c636cd13525b024e90d52) - Lean the legend and contributor-bar hatching the same way as the charts.

  The diagonal hatching that marks AI-assisted work — and every other cross-kind collaboration — ran bottom-left to top-right in the charts but top-left to bottom-right in the legend swatches, tooltips and the contributor bars. All of them now lean bottom-left to top-right.

- [#156](https://github.com/kachkaev/repo-dive/pull/156) [`9c42adc`](https://github.com/kachkaev/repo-dive/commit/9c42adc15f22ad252fde2e24c8cf7459c5b4b3a4) - Wrap the dashboard's report header more gracefully on narrow screens.

  The coverage clause now moves to the next line as a whole instead of leaving `coverage:` stranded above its dates, and a `YYYY-MM-DD` date is never split across two lines at its hyphens.

## 0.13.0

### Minor Changes

- [#147](https://github.com/kachkaev/repo-dive/pull/147) [`18b466e`](https://github.com/kachkaev/repo-dive/commit/18b466e9e61edc06a8a4b9589cd608cf67c1ff6a) - Lead the report with the commit charts and open the commit calendar on more history.

  Commit calendar, commits per month and churn per month now follow the lines-of-code chart, with the two dependency charts after them. The calendar opens on the repo's whole history when that spans five calendar years or fewer, on the last five years beyond that, and on the rolling twelve months only for a repo under a year old. Its range dropdown now names the span it covers ("All 7 years") and drops the ranges the repo is too young to fill.

- [#152](https://github.com/kachkaev/repo-dive/pull/152) [`86c5178`](https://github.com/kachkaev/repo-dive/commit/86c51784b25a27d34328e1f279d8cc3a21ae6a47) - Default the lines-of-code chart to age shading and name the year shades in a second legend.

  The split control now reads "by language, by contributor, all lines" and the shading control leads with "shade by year written", the default whenever the surviving lines span at least two calendar years — with a single year band, shading would render identically to no shading. In the by-language and by-contributor splits, a second legend below the group legend names the year bands in the base blue, so the shades no longer go unexplained; it stands well off from the group legend so the two never read as one list. Wrapped legends across the dashboard now balance their rows instead of stranding the last item (usually "Other") alone on the final row.

### Patch Changes

- [#151](https://github.com/kachkaev/repo-dive/pull/151) [`35d44d0`](https://github.com/kachkaev/repo-dive/commit/35d44d0de9ea62c686c6d2ea0ba756c39b7b7212) - Hide the "Dependencies over time" chart when no commit ever resolved a lockfile. A repo outside the npm ecosystem (e.g. a Python project) carries a dependency row for every scanned commit, all zeros — the report now drops the empty chart instead of drawing a blank axis, matching how the direct-dependencies chart already behaves.

- [#148](https://github.com/kachkaev/repo-dive/pull/148) [`fee233b`](https://github.com/kachkaev/repo-dive/commit/fee233bdfed77d3a9633e6bfff48b4b8e2aa5c65) - Keep the chart hover card from covering the hovered data point. The card now sits left of the dashed crosshair line, flipping to the right side only when the cursor is too close to the chart's start to fit it. The commit calendar's day tooltip similarly moves up-and-left of the hovered cell, so the days ahead of it stay visible.

- [#147](https://github.com/kachkaev/repo-dive/pull/147) [`18b466e`](https://github.com/kachkaev/repo-dive/commit/18b466e9e61edc06a8a4b9589cd608cf67c1ff6a) - Rename the report's "Fighting the linter" section to "Loose ends".

  Its third series counts TODO/FIXME/HACK/XXX comments, which are not linter suppressions, so neither the old title nor its "suppression comments" subtitle covered what the chart plots. The subtitle now names all three families instead.

## 0.12.0

### Minor Changes

- [#145](https://github.com/kachkaev/repo-dive/pull/145) [`f5279cf`](https://github.com/kachkaev/repo-dive/commit/f5279cf876f45ea1e37a7ab9e894ddf926acfe4a) - Name contributors in the lines-of-code chart instead of listing their email addresses.

  The "by contributor" split used to label each band with an address, so a published report spelled one out for every top contributor while the Contributors section right below it showed names. Both now go by name: a configured `displayName`, else the name git recorded on the person's commits, else the username their address is built around (`alice@example.com` → `alice`), and the address itself only when there is nothing else to show. The contributors table keeps its email column, so people who spell their name the same way stay distinguishable. Re-run `repo-dive index` to relabel an existing catalog; no re-scan needed.

### Patch Changes

- [#143](https://github.com/kachkaev/repo-dive/pull/143) [`2f9060a`](https://github.com/kachkaev/repo-dive/commit/2f9060a90fe0739dac113eb49bec5758cbd72d26) - Count contributors whose name ends in `bot` as bots.

  The kind is derived from the name when the config leaves it unset, and previously only recognized the usual suspects — renovate, dependabot, github-actions and anything with a `[bot]` suffix. A trailing `bot` word now counts too, so `Release bot` and `deploy-bot` land in the bot row while names that merely end in those letters, like `Kate Talbot`, stay human. Re-run `repo-dive index` on an existing catalog to reclassify past commits — no re-scan needed.

- [#138](https://github.com/kachkaev/repo-dive/pull/138) [`bdb81c1`](https://github.com/kachkaev/repo-dive/commit/bdb81c1303906c0573b35407b9255992abaea88a) - Match the corner radius of dashboard cards to the toggles and selects above them.

  Section cards and the stat tiles below the page title were rounded one step more than every control in the report, which read as two competing radii on the same screen. They now use the same 6px corners as the toggle groups, selects and tooltips.

- [#144](https://github.com/kachkaev/repo-dive/pull/144) [`185852c`](https://github.com/kachkaev/repo-dive/commit/185852c22693a03232961ca7c0732323938f9cf2) - Show a spinner over a chart that has been dimmed for more than half a second. Switching a chart's toggles dims the outgoing chart until the new one is ready, and on a large repository that wait could read as a freeze rather than as loading. Quick switches look exactly as before: the spinner only fades in once the wait passes half a second.

## 0.11.1

### Patch Changes

- [#136](https://github.com/kachkaev/repo-dive/pull/136) [`945baed`](https://github.com/kachkaev/repo-dive/commit/945baed017248996ee876817cef37d5e2c49c384) - Reveal dashboard sections one per paint behind a loading placeholder. First paint stops at the header and the stat tiles; each section then mounts in its own interruptible pass behind a placeholder — the next section's heading over a small spinner. The page also reserves its scrollbar from the start, so always-visible scrollbars no longer shift the layout mid-load.

- [#135](https://github.com/kachkaev/repo-dive/pull/135) [`916f2ff`](https://github.com/kachkaev/repo-dive/commit/916f2ff6c373bad0c8cc144830cd78a8b4c1d0fc) - Spell out the day of the week, and name it in every chart tooltip that shows a date. Dates now read "2025-10-02 · Thursday"; two-letter abbreviations stay in the commit calendar's row gutter, where they have to fit 10px cells. The commits-per-month tooltip names the month instead of the mid-month timestamp it had been reporting as a date.

## 0.11.0

### Minor Changes

- [#125](https://github.com/kachkaev/repo-dive/pull/125) [`c5ede81`](https://github.com/kachkaev/repo-dive/commit/c5ede81a0e104c991955257126942a6798973848) - Add a GitHub Action for generating reports in CI.

  The repository now doubles as a composite GitHub Action, so any project can produce and refresh its report inside GitHub Actions instead of on somebody's laptop:

  ```yaml
  - uses: actions/checkout@v7
    with:
      fetch-depth: 0
  - uses: kachkaev/repo-dive@main
  ```

  It runs scan → index → report and uploads the self-contained HTML report as an artifact viewable from the run page. Scans that hit the configurable time limit bank their progress to the Actions cache, so re-runs resume where the previous one stopped. See [docs/github-action.md](https://github.com/kachkaev/repo-dive/blob/main/docs/github-action.md) for all inputs, publishing to GitHub Pages and analyzing repositories other than the workflow's own.

### Patch Changes

- [#129](https://github.com/kachkaev/repo-dive/pull/129) [`5b0b667`](https://github.com/kachkaev/repo-dive/commit/5b0b667e3c9770dbf0a43e5cc3a79db1f90d6103) - Align the dashboard header's hover states and unify tooltip styling with the charts. The repo breadcrumb takes its hover color as a whole so it reads as one link, dates without a link lose their link-like dotted underline in favor of a `help` cursor, and the design-system tooltip adopts the muted bordered card the chart tooltips already use.

- [#128](https://github.com/kachkaev/repo-dive/pull/128) [`150edb3`](https://github.com/kachkaev/repo-dive/commit/150edb3e35a8ffee41eb1567b522e388e28c6be2) - Keep the dashboard responsive while charts re-render, and stagger the initial load. Chart controls now apply instantly: the expensive SVG re-render happens in an interruptible deferred pass, with the outgoing chart dimming slightly until the new one is ready. First paint stops at the header, the stat tiles and the first chart, so the report appears sooner and stays interactive while the sections below the fold fill in.

- [#126](https://github.com/kachkaev/repo-dive/pull/126) [`cddd986`](https://github.com/kachkaev/repo-dive/commit/cddd9868293d3301bfbdba299bfa4307ca60c260) - Hold the "Lines of code" value axis still across the chart's toggles. The axis used to scale to whichever variant was on screen, so switching the split or the age shading could rescale the areas under the cursor. Both axes now share one domain computed from the union of the two data sources, so where per-commit counts and `git blame` disagree the areas differ visibly instead of each stretching to fill the frame.

- [#124](https://github.com/kachkaev/repo-dive/pull/124) [`96d01cd`](https://github.com/kachkaev/repo-dive/commit/96d01cd0280ecb8c08be83aa10ff626ee1d1a486) - Keep the commit calendar's range select from hopping between rows on narrow screens. The select was as wide as the label it happened to be showing, so picking "Last 12 months" over "2019" resized it by up to 60px — enough to move it onto the second row. It now sits in a fixed-width slot, while the control itself still hugs its own label.

## 0.10.0

### Minor Changes

- [#119](https://github.com/kachkaev/repo-dive/pull/119) [`72566b4`](https://github.com/kachkaev/repo-dive/commit/72566b41e0e35bab7583a04721f63db2265ae78c) - Unify the lines-of-code timelines into one "Lines of code" chart with toggles. "Lines by language", "Code survival by cohort" and "Code survival by contributor" become a single chart, placed before all others, switched by three segmented controls: all lines | by language | by contributor, no shading | shade by year written, and absolute counts | percentage. Every chart section now shares one layout — title, subtitle, controls, then a frame holding only the visual with its legend centered below, and data tables after the frame — so the calendar's and contributors' own filters moved out of their frames into the same flat segmented style. Options whose data is missing from an older `dashboard.json` are disabled with an explanatory tooltip; existing catalogs render without a re-scan.

### Patch Changes

- [#121](https://github.com/kachkaev/repo-dive/pull/121) [`6d06aee`](https://github.com/kachkaev/repo-dive/commit/6d06aeea247dca06196bdb71a4a458ab66797ebb) - Anchor the dashboard's AI-commit share to when the catalog was generated instead of to wall-clock now. The tile covers the last 90 days, but the window was measured back from the moment the page happened to be opened, so any `dashboard.json` older than 90 days matched no commits at all and rendered an em dash. The window now runs back from `generatedAt`, which every other date in the report is already anchored to.

- [#120](https://github.com/kachkaev/repo-dive/pull/120) [`cd99310`](https://github.com/kachkaev/repo-dive/commit/cd993106d1f5671890c3df6013e62c83e7754a2b) - Include the repository's first commit in every sampling policy. Period policies keep the newest commit per period, so sampled collectors like `survival` started their timelines at the first period boundary instead of the repository's birth; both endpoints — HEAD and the first commit — are now always sampled. Existing catalogs heal on the next `repo-dive scan` (no `--force` needed); run `repo-dive index` afterwards.

## 0.9.0

### Minor Changes

- [#106](https://github.com/kachkaev/repo-dive/pull/106) [`0b97bf9`](https://github.com/kachkaev/repo-dive/commit/0b97bf91f74ad449168da64f764a7ee8a28b6d73) - Sharpen the commit calendar's edges, labels and readouts. Days outside the report's coverage are drawn as outlines instead of being left blank, so "we have no data" reads differently from "no commits", and a month whose 1st does not land on the first day of the week has its label shifted one column right. Two-letter day names ("Mo", "Tu") buy back enough width that the widest possible year no longer scrolls horizontally. A day's detail moved out of the caption and into a tooltip styled like the other charts' hover cards, so the calendar no longer changes height as the pointer travels across it; the caption now gives the range's total and the busiest day a line each.

- [#103](https://github.com/kachkaev/repo-dive/pull/103) [`9fe9206`](https://github.com/kachkaev/repo-dive/commit/9fe920617ed26b4b19f5a443c46865298dc50f13) - Rework the report header around the repository's own identity. The heading is now a breadcrumb of the `origin` remote — `kachkaev / repo-dive` under the GitHub or GitLab mark — linking to the repository itself; a checkout with no remote keeps its directory name, unlinked, which also fixes the published examples being titled "analyzed". The line below reads `Analyzed by repo-dive at <date> · coverage: <first> — <last>`, where each date carries a tooltip with its full timestamp and, on GitHub and GitLab, links to the commit it comes from. The stat tiles lose "Suppressions" — the directives chart covers it in more depth — and "Commits" now spells out how many contributors produced them. `dashboard.json` gains `repo.remoteUrl`, `repo.firstCommitSha` and `repo.lastCommitSha`: run `index` to rebuild it (older files still render, minus the new links).

### Patch Changes

- [#88](https://github.com/kachkaev/repo-dive/pull/88) [`aefe65b`](https://github.com/kachkaev/repo-dive/commit/aefe65b87385c926385051f0b062ba52aedb4b87) - Build the dashboard with a relative base (`./`), so the bundle works from any directory of any static host — not only a domain root. This matters when copying `dist/dashboard` together with a `dashboard.json` onto static hosting such as GitHub Pages, where the absolute `/assets/…` URLs used to 404.

- [#107](https://github.com/kachkaev/repo-dive/pull/107) [`e9a8f86`](https://github.com/kachkaev/repo-dive/commit/e9a8f86d7db99b83377ea61cb0eb86d9d10040b8) - Make `repo-dive ignore` write in each file's own style, and leave alone the files no tool needs it in. The command used to end every ignore file with the same three lines; it now slots the entry in at its letter in an alphabetically ordered list, appends a bare line to a plain one, adds a comment only where the file keeps its patterns in commented groups, and spells the path the way the file spells paths (anchored, trailing slash, `\r\n` line endings).

  Some files get nothing at all now, because the tool reading them already skips the catalog: `.prettierignore` when the repository has a root `.gitignore`, `.npmignore` when `package.json` has a `files` array, and `.eslintignore` when eslint reads a flat config. The warning from `scan`, `index` and `status` goes by the same rules, and entries written by earlier versions are still recognized — nothing is rewritten, and re-running adds nothing.

- [#102](https://github.com/kachkaev/repo-dive/pull/102) [`ae17729`](https://github.com/kachkaev/repo-dive/commit/ae177298112af2a50ee7844fa11836b1ad493bb2) - Plot measurements of the tree against the committer date so rebased history stops zigzagging. Every chart used to place each commit at its **author** date, which under a rebase or squash-merge workflow can sit months before the commit landed — on ollama's mainline it steps backwards 364 times, which is what produced the dense vertical stripes across the stacked areas. Measurements of the tree (lines by language, file types, suppressions, dependencies, code-survival totals) are now positioned by the **committer** date, the only one of the two that runs forwards along the history; counts of work (the commit calendar, commits and churn per month, the AI-commit stat) keep binning by the **author** date, which is also the clock `git blame` reports for survival cohorts. Attribution is unchanged, and the cube's `commits` table gains a `committed_at` column next to `authored_at` so queries can pick either. Existing catalogs heal on the next `repo-dive index` — no re-scan needed.

## 0.8.0

### Minor Changes

- [#84](https://github.com/kachkaev/repo-dive/pull/84) [`f1f99df`](https://github.com/kachkaev/repo-dive/commit/f1f99dffa79ac62247fdfea392d3eec427633d46) - Merge the "AI co-authors" and "Contributors" dashboard sections into one, so humans, AI agents and bots are measured the same way. The section gains an `All | Humans | AI agents | Bots` filter and gives every contributor a pair of bars: commits they authored, hatched at the tail where another kind co-authored them, and — the inverse — commits of other kinds they co-authored, colored by whom they helped. Co-authors now resolve through the same identity pipeline as authors, so `contributors.aliases` applies to `Co-authored-by:` trailers and an agent that only ever co-authors gets its own row. Bots and AI agents are keyed by name as well as email, since they share vendor `noreply` addresses — give them an alias group with a `displayName` to merge the variants. `dashboard.json` drops `aiIdentities` and records `assistedBy` / `assisted` per contributor: run `index` to rebuild it.

## 0.7.0

### Minor Changes

- [#75](https://github.com/kachkaev/repo-dive/pull/75) [`8392a07`](https://github.com/kachkaev/repo-dive/commit/8392a075a89414d83e89f25df3812b00004e33f2) - Warn when ignore files miss the catalog, and make its location configurable. The catalog hides itself from git with a nested `.gitignore`, but prettier, markdownlint, cspell, eslint, `docker build` and `npm pack` each read a single ignore file at the repository root, so its thousands of files quietly became their input. `scan`, `index` and `status` now warn about root `.*ignore` files that do not cover the catalog, and the new `repo-dive ignore` command appends the entry to each of them (`--dry-run` to preview; no files are created). A new `catalog` config section moves the catalog anywhere via `catalog.dir` — pointing it outside the repository skips the check altogether — and `catalog.checkIgnoreFiles: false` silences the warning.

- [#77](https://github.com/kachkaev/repo-dive/pull/77) [`691f385`](https://github.com/kachkaev/repo-dive/commit/691f385a22d520dfca81f018a102d426ee9c6d73) - Count lines by language in-process instead of shelling out to `tokei`, so both halves of the "Lines by language" chart describe the same code. Unshaded, the chart came from `tokei`, which counts lockfiles, minified bundles and generated data; shaded by year, it came from `git blame`, which covers only scannable source — so a repo whose largest `.json` is a lockfile lost a whole language band the moment the toggle was ticked. The `languages` collector now counts lines itself over exactly the file set `survival` blames, sampling every commit rather than monthly, so toggling shading changes nothing but the shading and `tokei` no longer has to be installed. The collector version is bumped, so run `scan` again to recount; `gc --stale` clears the superseded snapshots.

- [#76](https://github.com/kachkaev/repo-dive/pull/76) [`3b6b208`](https://github.com/kachkaev/repo-dive/commit/3b6b208263c600c08afe13fcb3f74997e77196f8) - Sample the `survival` collector monthly instead of quarterly, so code-survival charts plot a point per month like the rest of the dashboard. Scans cost roughly 3× more blame snapshots as a result — pass `scan --sample quarterly` for the old cadence on large repositories. Existing quarterly snapshots are reused; re-run `scan` to fill in the months between them, then `index`.

### Patch Changes

- [#74](https://github.com/kachkaev/repo-dive/pull/74) [`ff7894b`](https://github.com/kachkaev/repo-dive/commit/ff7894bc65804dc1ca5dd74306863e6c5e108977) - Rebuild the dashboard's controls on shadcn-style Base UI primitives. The commit-calendar range dropdown, the "Shade by year written" checkboxes and the contributor-kind filter chips now use canonical shadcn components backed by `@base-ui/react`, so they are keyboard-accessible and consistently styled in both themes. The commit calendar scrolls inside a shadcn scroll area with a slim themed scrollbar instead of the chunky native one, most visible on Windows. Interaction cues are tidied up along the way: the pointer cursor is reserved for links, and non-interactive elements no longer light up on hover.

- [#79](https://github.com/kachkaev/repo-dive/pull/79) [`b4239be`](https://github.com/kachkaev/repo-dive/commit/b4239be4e6f4388d05e3d0bace2d7b9e474a30cb) - Fix the commit-calendar cell stacks bailing out of React Compiler, restoring their build-time memoization. The stacked rectangles are now assembled with a plain loop instead of reassigning a captured offset inside a `.map()` callback, which the compiler rejects — the calendar renders identically.

- [#73](https://github.com/kachkaev/repo-dive/pull/73) [`8d7ee24`](https://github.com/kachkaev/repo-dive/commit/8d7ee24b76d697e1b0fd7680011316b587f3dbb1) - Align Effect usage with v4 community best practices. Errors are now tagged classes with typed error channels, platform services are provided once at the CLI entrypoint, and concurrent scans collect results instead of mutating shared counters. User-visible fixes come with it: `--help` exits 0 instead of 1, Ctrl+C in `gc` prompts is a clean interrupt (exit code 130) rather than an "Aborted." error, and `--no-open` is now the built-in negation of a standard `--open` boolean flag.

## 0.6.0

### Minor Changes

- [#64](https://github.com/kachkaev/repo-dive/pull/64) [`bb126b7`](https://github.com/kachkaev/repo-dive/commit/bb126b753697b0e4d20cf7162e633b43faace708) - Add a GitHub-style commit calendar to the dashboard. The new **"Commit calendar"** section shows commits per day as a heatmap, with horizontal gaps between months; a range dropdown switches between the last 12 months, this year, the last 3 years, all years and any individual year, rendering one strip per year, newest first. Cell intensity uses quartiles of nonzero daily counts across the whole history, so switching ranges never recolors a day, and hovering a cell reveals its date, commit count and AI-assisted share. A new `charts.weekStartsOn` config option (`"monday"` by default, `"sunday"` also supported) sets the first day of the week for calendar-shaped charts.

- [#69](https://github.com/kachkaev/repo-dive/pull/69) [`a349473`](https://github.com/kachkaev/repo-dive/commit/a349473f7a531d5414804802e004e9afcbf9b0b4) - Add a universal contributor-kind legend across the dashboard: reserved colors for humans (blue), bots (amber) and AI agents (plum), with diagonal hatching marking AI-assisted work. The commit calendar stacks each day's cell by author kind and gains kind filter chips, commits per month splits into Human / Human · AI-assisted / AI agent / Bot, the churn chart hatches AI-assisted added lines, and survival by contributor folds bots and AI agents into one band per kind. `dashboard.json` now records each commit's author kind and drops its `monthly` rollup: run `index` to rebuild it.

## 0.5.0

### Minor Changes

- [#59](https://github.com/kachkaev/repo-dive/pull/59) [`566bd64`](https://github.com/kachkaev/repo-dive/commit/566bd6402728d2607dc4e91d713fb2681e465a3d) - Count direct dependencies from `package.json` manifests and chart them over time. The dependencies collector now reads every `package.json` in a commit's tree and counts the `dependencies`, `devDependencies` and `optionalDependencies` it declares, which is accurate for every package manager — including yarn and npm v1, whose lockfiles do not record which packages are direct and so previously reported zero. The dashboard gains a **"Direct dependencies over time"** chart stacked by kind, and the dependencies tile now shows the number of `package.json` files. The collector version is bumped, so run `scan` again to read manifests across the existing history.

### Patch Changes

- [#53](https://github.com/kachkaev/repo-dive/pull/53) [`b05cfaa`](https://github.com/kachkaev/repo-dive/commit/b05cfaae621d9e76e6a2e712697acf08f267adca) - Fix duplicate-key warnings in the contributor bar lists. `BarList` keyed each row by its label — a contributor's display name, which two distinct people can share — so React logged its "two children with the same key" error; items now carry a required `id` used as the key.

- [#57](https://github.com/kachkaev/repo-dive/pull/57) [`b5cd6c3`](https://github.com/kachkaev/repo-dive/commit/b5cd6c349a46e0e00a2cbe374ba66fdef712607f) - Enable React Compiler in the dashboard so chart hover no longer re-renders the stacked areas and bars. Moving the cursor across a time-series or diverging-bar chart now updates only the crosshair and tooltip; the shapes underneath stay put instead of being reconciled on every mouse move.

- [#62](https://github.com/kachkaev/repo-dive/pull/62) [`e115add`](https://github.com/kachkaev/repo-dive/commit/e115addfb0fb0c2eb2ddbf88878b6cb8d22872f5) - Change the dashboard's default port from `4936` to `2141`. `2141` spells "DIVE" in Scrabble tile values (D=2, I=1, V=4, E=1), a nod to the project name, whereas `4936` was arbitrary. It stays in the registered range and below the OS ephemeral range, and IANA has no service assigned to it; pass `--port` to override it, exactly as before.

- [#54](https://github.com/kachkaev/repo-dive/pull/54) [`fa4cc9e`](https://github.com/kachkaev/repo-dive/commit/fa4cc9e69ec5a40127291ffb6c95c01447beedb9) - Read npm and yarn lockfiles in the dependencies collector, not just pnpm. `package-lock.json` (versions 1, 2 and 3) and `yarn.lock` (Classic and Berry) now produce the same manager-agnostic summary as pnpm, so a repository that used npm or yarn before switching shows its earlier history instead of a flat pre-pnpm stretch — though npm v1 and yarn lockfiles do not record which packages are direct, so their direct counts read zero. The chart ranks package managers by their peak usage rather than their latest value, so a manager retired mid-history stays its own named series across the whole timeline instead of folding into "Other". The collector version is bumped, so run `scan` again to pick up the newly readable lockfiles.

- [#60](https://github.com/kachkaev/repo-dive/pull/60) [`621c5bb`](https://github.com/kachkaev/repo-dive/commit/621c5bbb08923f299ca708a0d03c4253747e4558) - Actually stop the dashboard's stacked areas and bars from re-rendering while the cursor moves over a chart. Enabling React Compiler alone did not deliver this: it silently bailed on three components — including the main time-series chart — leaving them with no memoization after their `useMemo`s had been removed. Those patterns are rewritten, and the static marks (grid, areas, bars, lines, dots) moved into their own component whose props exclude hover state, so hovering now updates only the crosshair and tooltip. No visible change.

## 0.4.3

### Patch Changes

- [#42](https://github.com/kachkaev/repo-dive/pull/42) [`72d8d7b`](https://github.com/kachkaev/repo-dive/commit/72d8d7b6418e6fcfe1630416e46bdf36a05f7b3d) - Keep bar-chart bars inside the plot area. Bars are centred on their data point, so with the first and last points pinned to the chart edges the outermost bars spilled halfway past the left and right sides. Bar charts now inset the time scale by half a bucket slot — affecting commits per month and churn per month — while areas and lines, which want their points on the edges, keep the full width.

- [#41](https://github.com/kachkaev/repo-dive/pull/41) [`16d232b`](https://github.com/kachkaev/repo-dive/commit/16d232b178a61f6fe71ec8dd6518b7a6bc3fe1ea) - Show the dependencies chart against the repo's full timeline, and tell "no dependencies" apart from "not scanned". The chart used to begin at the first commit that carried a lockfile, often long after the repository started; its axis now starts at the first commit and the area steps up where the first lockfile appears. The hover crosshair tracks the cursor across the whole axis rather than snapping to the nearest data point, so the empty early stretch is inspectable: an unscanned instant reads "No data", a scanned commit with no lockfile reads "No lockfile". The collector records a `dependencies.scanned` marker to make that distinction real, so run `scan` again to backfill the pre-lockfile commits.

- [#38](https://github.com/kachkaev/repo-dive/pull/38) [`57f238a`](https://github.com/kachkaev/repo-dive/commit/57f238a235145415b221c20d89eb47b57689e270) - Bring "Shade by year written" to the lines-by-language chart, mirroring the toggle the code-survival-by-contributor chart already had. Because tokei snapshots carry no per-line age, shading switches the chart to blame-based data: languages are approximated from file extensions, only scannable source files are counted, and the subtitle changes to say so. Languages shared with the tokei view keep its colors, so toggling never recolors the stack, and it composes with percent mode — the normalized view shows old cohorts thinning inside each language's share. Existing catalogs pick it up on the next `repo-dive index`, no re-scan needed.

- [#43](https://github.com/kachkaev/repo-dive/pull/43) [`b85be0f`](https://github.com/kachkaev/repo-dive/commit/b85be0fca7c67c0fd25d0746e7d2f84094665cd1) - Drop the redundant `[bot]` suffix from auto-derived contributor names. Bots and AI agents already carry a kind badge (🤖 / ✨), so `🤖 renovate[bot]` labelled the same thing twice; names are now tidied when derived, giving `🤖 Renovate` and `🤖 Dependabot`. An explicit `displayName` in your config is still used verbatim, and existing catalogs heal on the next `repo-dive index`.

- [#37](https://github.com/kachkaev/repo-dive/pull/37) [`cfc01d3`](https://github.com/kachkaev/repo-dive/commit/cfc01d3239cd95ea917f4f1409d668c595c7619b) - Add a percent mode to stacked time-series charts. Every stacked chart with more than one series gains a `#`/`%` toggle next to its legend; percent mode renormalizes each date to its total, so shifts in share stay readable even while absolute volume grows. Tooltips on these charts now show the absolute value and the share side by side for every series, with the active mode's column emphasized.

## 0.4.2

### Patch Changes

- [#33](https://github.com/kachkaev/repo-dive/pull/33) [`733e681`](https://github.com/kachkaev/repo-dive/commit/733e68112a7a9151fbbc3164edec5947d639fc13) - Teach `gc` to reclaim the two kinds of dead weight it could not reach before:

  - **`gc --stale` now prunes the blob cache** (`.repo-dive/cache/blob-cache.sqlite`) as well as the catalog. Cached results are namespaced by `(collector, fingerprint)`, so entries under a fingerprint no registered collector still computes are unreachable by construction and can go without ever costing a re-scan of live data.
  - **`gc --off-mainline` removes snapshots that the cube already ignores** — tree snapshots stored under side-branch commits by pre-0.4.1 versions, roughly 27k of them on a repo like react. `--unreachable` could not clear them, since those commits are still reachable from HEAD; `log` outputs are left alone at every commit.

## 0.4.1

### Patch Changes

- [#24](https://github.com/kachkaev/repo-dive/pull/24) [`a196adf`](https://github.com/kachkaev/repo-dive/commit/a196adf81ed4fac06cb443589a79a605f360cf76) - Take tree snapshots only on HEAD's first-parent chain, removing the cliffs that appeared in every "state over time" chart. Sampling used to pick whichever commit was newest in a full `git log` walk, often one living on a side branch or arriving with a foreign history absorbed by an unrelated-histories merge — on react, monthly sampling kept landing on commits whose entire tree is the `compiler/` directory, dropping the lines-by-language and code-survival charts by 90%. Collectors whose output describes the tree at a commit (languages, survival, file-types, directives, dependencies, todo-comments) are now sampled from the first-parent chain only; `log` collectors still see every commit, since a commit's own authorship and diff are facts wherever it sits in the graph. Existing catalogs heal without a re-scan — `index` leaves off-mainline snapshots out of the cube and reports how many it skipped — then run `scan` again to fill the periods whose sample had been landing off the mainline.

- [#26](https://github.com/kachkaev/repo-dive/pull/26) [`a72fc66`](https://github.com/kachkaev/repo-dive/commit/a72fc66f254c7f829f7948a9917b941ec1130262) - Report `status` progress against each collector's sampling target rather than the repository's full commit count. A monthly collector that had captured everything it will ever capture used to read `languages: 1/45 commits collected`; it now reads `languages: 1/1 commits collected (monthly sample of 45)`, so a complete collector looks complete and the policy behind the smaller target is visible.

## 0.4.0

### Minor Changes

- **Renamed from `repo-insighter` to `repo-dive`.** The old name was a working title — "insighter" is not a word, and it was awkward to say and easy to misspell. Install `repo-dive` instead; `repo-insighter` is deprecated on npm and receives no further releases.

  Everything user-facing follows the new name:

  - **Package and command** — `npx repo-dive`, and the config entry point is now `repo-dive/config`.
  - **Catalog folder** — `.repo-insighter/` → `.repo-dive/`, not migrated automatically: running against a repo that still has the old folder fails with a message telling you to `mv .repo-insighter .repo-dive`, so a full re-scan is never triggered by accident.
  - **Config file** — `repo-insighter.config.ts` → `repo-dive.config.ts` (`.mts`/`.mjs`/`.js` likewise); the old filename is no longer read.
  - **Exported type** — `RepoInsighterConfig` → `RepoDiveConfig`, with `defineConfig` unchanged.

  No behavior changed beyond the rename, and version numbering continues from 0.3.0 rather than restarting.

## 0.3.0

### Minor Changes

- [#7](https://github.com/kachkaev/repo-dive/pull/7) [`8d88562`](https://github.com/kachkaev/repo-dive/commit/8d88562b3b9717828378c6dd3dc8996695704280) - Add a `dependencies` collector that counts a repository's packages from its package-manager lockfiles. It tracks the total resolved packages a lockfile pins, attributed to its package manager, at every commit, plus direct and dev dependencies counted per workspace importer — so a monorepo's duplicates add up and distinct versions of the same package count separately. Only `pnpm-lock.yaml` (v9) is parsed for now, behind a per-package-manager registry that npm, yarn and bun can slot into later. The dashboard gains a **Dependencies** stat tile and a **Dependencies over time** chart.

- [#21](https://github.com/kachkaev/repo-dive/pull/21) [`d74a129`](https://github.com/kachkaev/repo-dive/commit/d74a129880f18bfa0a529439afd6f6e0a4d31e82) - Break the code-survival charts down by the year each surviving line was authored. **Survival by contributor** gains a **"Shade by year written"** checkbox that splits every contributor's area into per-year age bands — lightness shades of their base color, the newest year at full color — while the legend and tooltip stay one row per contributor; **survival by cohort** flips its ramp to match. Both charts share a single repo-wide set of age shades, capped at 10 years, with years beyond the window folding into one `≤YYYY` band. `dashboard.json` survival rows gain a `byContributorYear` field, rebuilt from cached facts on the next `index`; older dashboards fall back to the flat contributor chart.

### Patch Changes

- [#20](https://github.com/kachkaev/repo-dive/pull/20) [`b93c771`](https://github.com/kachkaev/repo-dive/commit/b93c7716175d156fdce4756566f7dea72c9b4d38) - Key each collector's cached output by a **fingerprint** instead of its bare version. The fingerprint hashes the collector's `version` together with the slice of config it declares a dependency on via the new optional `Collector.cacheConfig`, so a collector re-collects whenever either changes — and only that collector re-collects. Config that solely affects `normalize` (contributor aliases, chart caps) is deliberately excluded, since `index` re-normalizes on every run. Upgrading resets the catalog's blob cache and sidecar keys, so the next `scan` re-collects everything once (cheap, resumable).

- [#11](https://github.com/kachkaev/repo-dive/pull/11) [`27d2342`](https://github.com/kachkaev/repo-dive/commit/27d23428903cc0d0c8d628100ea7f20b4a875770) - Fix the `todo-comments` collector reporting 0 TODO/FIXME/HACK/XXX comments in existing catalogs. An early build recorded zeros for every commit, and because the per-blob cache is version-keyed those stale zeros survived every re-scan; bumping the collector version invalidates them, so the next `scan` re-collects correctly (no `--force` needed).

## 0.2.0

### Minor Changes

- [`2ad06f6`](https://github.com/kachkaev/repo-dive/commit/2ad06f64e76e00026631a6395197d5d937e73be9) - Add an optional `repo-insighter.config.ts` at the root of the analyzed repository (knip-style; `.mjs`/`.js` also accepted). Everything keeps working with zero config.

  - **Contributor aliases** — `contributors.aliases` declares groups of email identities that belong to one person; the first entry of each group is canonical, and a group can also set a `displayName`, a `url` and a `kind`. `index` merges them before building the cube, so commit and churn attribution, the contributors table and code survival by contributor all count each person once.
  - **Contributor kinds** — each contributor is a `human` (default), `bot` or `ai` agent, set per alias group or auto-derived from the commit author's name and email. The dashboard badges non-humans with an icon and lists bots and AI agents separately from human contributors.
  - **Configurable chart cap** — `contributors.maxInCharts` (default 10) sets how many contributors the per-contributor charts keep before folding the rest into "Other".

  Import `defineConfig` from the new `repo-insighter/config` entry point for type-checking and editor IntelliSense.

## 0.1.1

### Patch Changes

- [`0ec82a1`](https://github.com/kachkaev/repo-dive/commit/0ec82a18ac89fc4d9adc50dca160f52cd61c062c) - Declare the true Node floor: `node:sqlite` (used by index/query/mcp) requires Node ≥ 22.13, and `engines` now says so instead of promising 22.0.
- [`0ec82a1`](https://github.com/kachkaev/repo-dive/commit/0ec82a18ac89fc4d9adc50dca160f52cd61c062c) - Speed up scans of large repositories: log-strategy collectors (commit-meta, churn) batch the whole history into one `git log` pass, and content-scanning collectors (directives, todo-comments) cache results per blob, so only never-seen file contents are scanned. Survival sampling defaults to quarterly.

## 0.1.0

### Minor Changes

- [`17ad1f1`](https://github.com/kachkaev/repo-dive/commit/17ad1f1922f87c0b2c0a7182179656b1a67ad925) - Ask the repository questions: new `query` command runs read-only SQL against the metrics cube, and `repo-insighter mcp` serves the cube over the Model Context Protocol (stdio) with `schema` and `query` tools for AI agents.

## 0.0.3

### Patch Changes

- [`4181c5b`](https://github.com/kachkaev/repo-dive/commit/4181c5b5ce35e2500b864248121a1505d27a1483) - New `report` command: exports the dashboard as one self-contained HTML file (charts, data and styles inlined) that opens anywhere without installing anything.

## 0.0.2

### Patch Changes

- [`69bfbe4`](https://github.com/kachkaev/repo-dive/commit/69bfbe4d765b710c0e7ddd7d9c94172533f17f46) - Bare `npx repo-insighter` now runs the whole pipeline — scan, index and dashboard (with browser auto-open) — and scan progress includes a rate/ETA estimate.

## 0.0.1

### Patch Changes

- `index` command (SQLite metrics cube + dashboard data) and `dashboard` command serving an interactive React/visx dashboard: languages over time, monthly commits with AI co-author share, churn, lint-suppression trends, top suppressed rules, code survival by cohort and author.

- Four new collectors (languages via tokei, eslint/ts directives, todo-comments, line survival via blame), commit trailers in commit-meta, per-collector sampling policies, and lifecycle commands: `collectors` and interactive `gc`.

- AI co-author detection excludes automation bots (renovate, dependabot, github-actions); GitHub noreply author emails are shortened to usernames in dashboard data.

- README reflects the implemented pipeline and npx-based usage from inside the analyzed repository.

- Initial end-to-end release test: catalog scaffolding, first collectors (`commit-meta`, `churn`, `file-types`) and the `scan`/`status` commands.
