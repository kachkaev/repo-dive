# Effect UI dashboard

The dashboard, built with [Effect UI](https://ui.effect.website/article.md), the Effect team's Elm-style UI framework.
It is a port of the React dashboard in [`../dashboard-react`](../dashboard-react).
It reads the same `dashboard.json` and aims to replicate the React dashboard's UX verbatim: the same layout, classes, interactions, hover cards, tooltips and keyboard behavior.

This build is the default since 0.22.0.
React stays as a fallback: the CLI serves or exports it with `--ui react` on the bare pipeline, `dashboard` and `report`, and the GitHub Action takes `ui: react`.
While both exist, they are kept in step: a change made in one dashboard is carried over to the other.

This README is the guide to how this dashboard is put together, how to change it, and how to carry a change from one dashboard to the other.
Read it with the other dashboard's counterpart of the file you are changing open next to it.

## Ground rules

- **The two dashboards know nothing of each other.**
  Nothing here imports from `../dashboard-react`, and nothing there imports from here, so either folder can be deleted along with a few lines of CLI and config.
  Pure logic both need (`format.ts`, `history-range.ts`, `stacked-series.ts`, …) is **copied** with its tests, on purpose, and so is `styles.css`.
  Edit both copies in the same change: [`tests/dashboard-copies.test.ts`](../tests/dashboard-copies.test.ts) lists the files that must stay byte-identical and fails when one drifts.
  Add a new verbatim copy to its list, and delete the test together with either dashboard.
- **Same markup, same classes.**
  `src/styles.css` is a verbatim copy of the React one, and every element carries the classes and `data-*` attributes its React counterpart renders, so the pixels match.
  When the React code computes a class with `cn(...)`, inspect the rendered DOM and paste the merged class string; `pnpm fix:eslint` then sorts it.
  The semantic tokens and interaction conventions in the [editing-dashboard skill](../.agents/skills/editing-dashboard/SKILL.md) apply here as they do there.
  Every class string is linted, and options that carry classes are named `class` or `…Class` after `.class(…)`: see "Class strings are linted" in that skill.
- **Replicate first, improve later.**
  When Effect UI cannot reproduce a React behavior exactly, say so in a comment next to the code and add it to [Deviations](#deviations-from-the-react-dashboard).
- Effect UI ships inside the `effect` package since 4.2 as `effect/ui`, `effect/ui/html` and `effect/ui/kit`, so its version is Effect's.
  Every `effect/ui` module is marked `@stability unstable`, so its API can change with any `effect` bump.
- Read the docs that ship with the installed version, not the web: "Building user interfaces with `effect/ui`" in `node_modules/effect/AGENTS.md`, the guides and runnable examples it links to in `node_modules/effect/ai-docs/src/90_ui/`, and the JSDoc of `node_modules/effect/src/ui/kit/*.ts`.

## Running it

```sh
pnpm build       # builds dist/dashboard along with everything else
node dist/cli.js # scan + index + serve this dashboard for the current repo
node dist/cli.js report --out report.html
```

For a dev server with hot reload, copy a `dashboard.json` into `dashboard/public/` (gitignored) and run `pnpm dev:dashboard`.
It listens on port 5198, one below `pnpm dev:dashboard-react`, so both can run side by side for comparison.

## File layout

The tree follows the [fractal tree](../.agents/skills/fractal-tree-file-structure/SKILL.md) rules, so a folder belongs to the file of the same name, and mirrors `../dashboard-react/src`: `foo.tsx` there is `foo.ts` here.
Where React keeps a chart or all the sections in one long file, this tree splits it into a folder: look for the counterpart of `activity-calendar/strip-layout.ts` in `activity-calendar.tsx`, and of a section in `report-sections.tsx`.
Tests sit next to what they test and are mostly left out below.

```text
src/
├── main.ts                         # entry: mounts App with BrowserHost
├── scroll-to-hash-target.ts        # (+ test, copied) scrolls a #section link to its heading once revealed
├── app.ts                          # App: loads dashboard.json, header, stat tiles, ReportSections
├── data.ts                         # dashboard.json types (copied) + the LoadDashboardData query
├── styles.css                      # verbatim copy
├── vite-env.d.ts                   # Vite's client types
└── app/
    ├── report-header.ts            # the page's title, dates and links
    ├── report-sections.ts          # the list of sections, revealed one per frame
    ├── report-sections/
    │   ├── <name>-section.ts       # one file per section: heading, controls, chart call
    │   ├── history-range-select.ts # the kit's Select over the history ranges
    │   ├── frame-ticks.ts          # the reveal's clock: animation frames, or a task loop while hidden or stalled
    │   ├── contributors-in-range.ts (+ test, copied)
    │   └── shared/                 # what several sections share
    │       ├── report-section.ts   # the ReportSection type
    │       ├── history-ranges.ts, monthly-buckets.ts, commit-kinds.ts # derived from data, cached
    │       └── linters.ts, decimate.ts, repo-start-ms.ts
    ├── bar-list.ts                 # the simplest chart: a view function
    ├── contributor-bars.ts         # a view function too
    ├── activity-calendar.ts        # CommitCalendar
    ├── activity-calendar/
    │   ├── calendar-layout.ts      # calendarOf: everything the calendar draws, cached per input
    │   ├── day-totals.ts, intensity-levels.ts, strip-layout.ts, captions.ts # the pure logic it puts together
    │   ├── calendar-strip.ts       # draws one strip of months
    │   ├── cell-stack.ts           # what one cell of a strip stacks
    │   └── commit-fixture.ts       # commits for the calendar's tests
    ├── diverging-bars.ts           # DivergingBars (churn)
    ├── diverging-bars/diverging-layout.ts # its scales, ticks and bar positions
    ├── time-stack-chart.ts         # TimeSeriesChart: area, bar and line
    ├── time-stack-chart/
    │   ├── chart-marks.ts, hover-tooltip.ts, legend-state.ts
    │   └── shared/                 # geometry.ts, schemas.ts
    ├── survival-timeline.ts        # SurvivalTimeline on TimeSeriesChart, with its controls
    ├── survival-timeline/
    │   ├── survival-variants.ts    # the rows and series of each split and shading
    │   ├── year-bands.ts           # age shading: one band per year
    │   └── survival-timeline-fixture.ts # props for its tests
    ├── lines-timeline.ts, files-timeline.ts # SurvivalTimeline for lines of code and number of files
    └── shared/
        ├── @ui-primitive/          # tooltip, select, toggle-group, scroll-area: kit parts with the shadcn classes; shared/top-layer-reset-class.ts
        ├── primitives.ts           # Section, SectionSkeleton, StatTile, Legend, DataTable
        ├── segmented-control.ts    # SegmentedControl, PercentControl
        ├── cn.ts                   # cn: joins class strings (no tailwind-merge) so the linter sees them
        ├── cached-by.ts            # cachedBy: derived data cached per key object (+ further arguments), one slot per key
        ├── axes.ts                 # visx's GridRows, AxisLeft and AxisBottom as view functions
        ├── contributor-kinds.ts    # kinds, their colors and labels, KindFilterControl, the kind Schemas
        ├── history-range-schema.ts # HistoryRangeSchema, for props and Models
        ├── bar-path.ts, category-colors.ts, format.ts, history-range.ts, stacked-series.ts, time-axis.ts # verbatim copies
        ├── survival-colors.ts      # copied, but for one import path
        ├── markdown.ts, icons.ts, crosshair-line.ts
        ├── measure-width.ts        # MeasureWidth mount (the React useMeasuredWidth)
        ├── track-pointer.ts        # TrackPointer mount (the React charts' onMouseMove)
        ├── dashboard-data-fixture.ts # a small dashboard.json for tests
        └── eventually.ts           # retries an assertion, for tests in a real host
```

A chart lives where the React one lives (`app/time-stack-chart.ts`, `app/activity-calendar.ts`, …), with any helpers it alone needs in a folder of the same name, and its section file calls it.

## How the app is put together

- `main.ts` mounts `App` with `BrowserHost.mount` and provides no Layers.
  Before that, it starts `scrollToHashTarget` (copied from the React dashboard with its test), which scrolls a `#section` link to its heading once the reveal draws it.
- `App` declares the `LoadDashboardData` query (in `data.ts`) and renders `AsyncResult.match` over it: nothing while it loads, the error page on failure, the report on success.
  The query reads the inlined `window.__REPO_DIVE_DATA__` of a `repo-dive report` export, or fetches `./dashboard.json`.
  `DashboardDataSchema` declares the shape rather than validating it, as the React app casts it.
- `ReportSections` lists every section in reading order (`reportSectionsOf`, built once per data) and reveals one per frame, showing the next section's heading over a spinner meanwhile, like the React `RevealSequentially`.
  The frames come from `frame-ticks.ts`: animation frames while the page is shown, and a `MessageChannel` task loop while it is hidden, which browsers don't throttle the way they throttle timers, so a report opened in a background tab is complete when shown.
  On a shown page, a frame that doesn't come within 100 ms (in an embedded webview out of sight, a covered window, or after a long task) hands the ticks to the task loop until that frame arrives, so the reveal always finishes and goes back to frames once they come.
- Each section lives in `report-sections/<name>-section.ts` and exports one `<name>SectionOf(data)` that returns a `ReportSection`, or `undefined` when the repo has nothing for it.
  The lines of code, number of files and contributors sections take a second argument, `maxContributorsInCharts`.
  A `ReportSection` has:
  - `id`: the section's chart annotation id, which also keys its node.
  - `skeleton`: the heading the reveal shows before the section arrives, or `undefined` for ghost bars.
    A section with a heading skeleton builds the heading, annotation included, in one place that its skeleton and its view share.
  - `view(h, key)`: draws the section — a `Section(h, …).key(key)` view for stateless sections, or the section's own component (`Name(h, { key, props })`) when it has controls.
- A section with controls is a component whose Model holds the controls' values (kind filter, percent mode, range).
  In React that state lives in `ReportSections`; here each section owns it, so a change to one chart touches only its section file.

## Writing a chart

### Component or view function

A chart without state (no hover, no toggles), like `bar-list.ts`, is a **view function**: `<M>(h: Html.H<M>, options) => builder`, named in CapitalCase.
Everything else is an **`Html.component`** in its own file:

```ts
const DivergingBarsMessage = UiSchema.TaggedEnum({
  ChangedWidth: { width: Schema.Number },
  MovedPointer: { x: Schema.Number },
  LeftPlot: {},
});

export const DivergingBars = Html.component({
  name: "DivergingBars",
  props: Schema.Struct({ points: Schema.Array(DivergingPoint) /* … */ }),
  model: Schema.Struct({
    width: Schema.Number,
    hoverIndex: Schema.NullOr(Schema.Number),
  }),
  message: DivergingBarsMessage,
}).make({
  init: () => ({ width: 0, hoverIndex: null }),
  update: {
    ChangedWidth: ($, { width }) => $.evolve({ width }),
    MovedPointer: ($, { x }) =>
      $.evolve({ hoverIndex: nearestIndex($.props, $.model.width, x) }),
    LeftPlot: ($) => $.evolve({ hoverIndex: null }),
  },
  view: (h, model) => Chart(h, h.props, model),
});
```

- **Props** are what the section passes in; **Model** is what only the chart knows (its width, the hovered point, hidden legend entries).
  Mirror the React `useState` calls in the Model, and the React props in the props Schema.
- **Messages** are facts in the past tense, named the way `effect/ui` names them (`MovedPointer`, `ClickedLegendItem`, `ChangedWidth`), never instructions (`SetHover`); see "Naming messages, events, Commands and mounts" in `node_modules/effect/ai-docs/src/90_ui/01_basics/`.
- Derive everything else in `view` from props and Model, as the React component derives it on every render.
  Effect UI has no `useMemo`: wrap expensive, rarely changing subtrees (the marks of a dense series, a "View data" table) in `h.lazy(fn, firstArg, ...args)`, which rebuilds only when an argument changes by `===`.
  Keep hover-dependent drawing (crosshair, hover card) outside those lazy subtrees.
- **Give every `h.lazy` call in one component instance its own first argument.**
  The runtime caches one node per first argument and gives it to the first call that uses that argument in a render; a later call in the same render with the same first argument (the same `listedContributors` for a table and a chart, say) is built afresh on every render.
  When two subtrees are built from the same data, lead one with a constant such as `h.lazy(Bars, "bars", rows, filter)`.
  Make sure each argument keeps its identity across renders: compute derived arrays once per input, never fresh in `view`.
  `cachedBy` in `shared/cached-by.ts` caches a function of a key object (`data`, or a chart's prop array) in a module-level `WeakMap`, as `historyOf`, `monthlyRowsOf` and `commitKindsOf` do.
  It takes further arguments too, compared by `===`, and keeps one slot per key: the last arguments and their result, so a key shared by two callers that pass different arguments recomputes on every call.
  A few places keep several results per key by hand, such as `calendarOf`, so that switching a filter or range back reuses its arrays.
- Props equality is shallow with a reference check first, so pass the same arrays on every render where possible (from `data`, or from a lazy builder) and keep large derived arrays out of props.
- Data that is the same everywhere, such as `data`, travels as a prop typed with `DashboardDataSchema`.
- The section calls the chart with its props and maps its events, if it has any, to its own messages:
  `DivergingBars(h, { props: { points, … } })`.
  Give a chart a `key` only when its section renders two of them, or to restart it (the calendar is re-keyed on its range, as the React one is remounted).

### Drawing SVG

There is no visx: `@visx/*` are React components.
SVG tags are builders on `h` like HTML ones: `h.svg`, `h.g`, `h.path`, `h.rect`, `h.line`, `h.defs`, `h.pattern`, and `h.svgText` for `<text>`.
Attribute values are strings with their SVG names (`stroke-width`, `viewBox`):

```ts
h.svg
  .attrs({ width: String(width), height: String(height) })
  .children(
    h.g
      .attr("transform", `translate(${margin.left},${margin.top})`)
      .children(
        bars.map((bar) =>
          h.path.key(bar.id).attrs({ d: barPath(bar), fill: bar.color }),
        ),
      ),
  );
```

For scales and shapes, use what visx wraps: `d3-scale` and `d3-shape` (curves, stacks), with their `@types/*`, are devDependencies at the versions visx pins.
visx's grid and axes are plain view functions over the scale's `ticks()` in `shared/axes.ts`, with the React charts' tick props (font size, color, anchor) as SVG attributes.
`useId()` (for `<pattern>` and `<clipPath>` ids) becomes `h.id("hatch")`, unique per instance.

### Measuring width

`shared/measure-width.ts` replaces `useMeasuredWidth`: a stream mount that reports the element's content width now and on every resize.

```ts
h.div
  .class("relative")
  .onMount(
    MeasureWidth().pipe(
      Mount.map((width) => ChartMessage.ChangedWidth({ width })),
    ),
  )
  .children(model.width > 0 && Plot(h, h.props, model));
```

An element takes one mount, so measure the container and track the pointer on another element.

### Hover, crosshair and hover cards

Effect UI elements hear `pointermove`, but only with the pointer's viewport position, so `shared/track-pointer.ts` stands in for the React charts' `onMouseMove` / `onMouseLeave` pair, which measure against the hover target: put it on the transparent hover `<rect>` over the plot area, and it reports the pointer relative to that rect, or `undefined` once it leaves.

```ts
h.rect
  .attrs({
    width: String(innerWidth),
    height: String(innerHeight),
    fill: "transparent",
  })
  .onMount(
    TrackPointer().pipe(
      Mount.map((position) =>
        position === undefined
          ? ChartMessage.LeftPlot()
          : ChartMessage.MovedPointer({ x: position.x }),
      ),
    ),
  );
```

Keep only what the view needs in the Model — the hovered index, not the raw position.
A chart whose crosshair follows the cursor through gaps in its data needs the instant under the cursor instead, and keeps the latest one on every move, as `TimeSeriesChart` does: the view snaps it to the nearest point, so a re-layout under a resting pointer snaps it afresh.
Elements whose own hover is all CSS (`hover:` classes) need nothing at all, as in `bar-list.ts`.

Each pointer move is a message and a render of the chart's view.
That is cheap when the marks are in `h.lazy` and only the crosshair and the hover card change, and when `update` returns the Model unchanged for a move that keeps the same hovered index (a chart that keeps the raw instant renders on every move, which its lazy marks keep cheap).
If a chart still lags, coalesce the moves: keep the last position in the mount and report it at most once per animation frame (a `requestAnimationFrame` in `TrackPointer`'s listener, or a variant of it), as browsers deliver `mousemove` far more often than they paint.

The crosshair (`shared/crosshair-line.ts`, ported) and the hover card are plain elements next to the `<svg>`, positioned with inline styles from the Model, exactly as in React; port the chart's hover card as a view function too.
Keep the crosshair's `will-change-transform` overlay: the reason it exists (repainting the marks under it) holds in any framework.

`pointerenter` / `pointerleave` are element events too (Effect UI has no `mouseenter` / `mouseleave`), which is enough for per-cell hover such as the calendar's.
They don't tell a tap from a mouse; check the payload's `pointerType` only where React does.
On a touch screen they fire at other moments than React's mouse events: see [Deviations](#deviations-from-the-react-dashboard).

### Tooltips

- **A tooltip on one trigger** (a link, a button, a legend item) uses `Tooltip` from `shared/@ui-primitive/tooltip.ts`: a component that owns its open state, takes the trigger's and the card's content as slots, and draws the React dashboard's card and arrow.
  See `report-header.ts`.
- **A tooltip that follows the hovered mark** (the calendar's day cells) is controlled by the chart: keep `open` and the hovered item in the chart's Model, give the hovered element an `id`, and call `effect/ui/kit`'s `Tooltip` directly with `props: { open, anchor: thatId, … }` and its `RequestedOpen` / `RequestedClose` events mapped to the chart's messages.
  Draw its positioner and popup with `TooltipContent(h, tooltip, content, { arrow: false })` from `tooltip.ts`, the counterpart of the React `TooltipContent` (`activity-calendar.tsx` passes `arrow={false}`); React's `anchor` is the kit Tooltip's own `anchor` prop here.
- `effect/ui/kit` places popups in the top layer as manual popovers, not in a portal: a popup inherits text styles from where it is written.
  Give every positioner and backdrop `topLayerResetClass` from `shared/@ui-primitive/shared/top-layer-reset-class.ts`, which undoes the browser's popover box and the inherited styles a portal on `<body>` would not carry.
- The native `title` attribute stays a native `title`, as in React (`bar-list.ts`, disabled segmented options).

### Controls and other primitives

| React (`../dashboard-react/src/app/shared`) | Effect UI (`src/app/shared`)                                                                                    |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `@ui-primitive/tooltip.tsx` (Base UI)       | `@ui-primitive/tooltip.ts` on the kit's `Tooltip`                                                               |
| `@ui-primitive/select.tsx` (Base UI)        | `@ui-primitive/select.ts` (markup) on the kit's `Select`; `report-sections/history-range-select.ts` owns `open` |
| `@ui-primitive/toggle-group.tsx` (Base UI)  | `@ui-primitive/toggle-group.ts` (markup) on the kit's `ToggleGroup`                                             |
| `@ui-primitive/scroll-area.tsx` (Base UI)   | `@ui-primitive/scroll-area.ts` (markup) on the kit's `ScrollArea`                                               |
| `segmented-control.tsx`                     | `segmented-control.ts` (`SegmentedControl`, `PercentControl`)                                                   |
| `contributor-kinds.tsx`                     | `contributor-kinds.ts`, in full                                                                                 |
| `primitives.tsx`                            | `primitives.ts`, in full; `Legend` items with toggles are `Tooltip` children keyed by label                     |
| `crosshair-line.tsx`                        | `crosshair-line.ts`, taking the x scale as a plain function                                                     |
| `stale-overlay.tsx`                         | not needed: Effect UI renders synchronously, so there is no stale render to dim                                 |
| `lucide-react` icons                        | `icons.ts`, the icon paths copied with lucide-react's attributes                                                |
| `use-measure.ts`                            | `measure-width.ts`                                                                                              |

Kit components are headless and mostly controlled: the consumer owns `open` and `value` and maps their `Requested*` / `Picked` / `Toggled` events to its own messages.
Draw each part with the classes and `data-slot` attributes the React primitive renders.
A component that owns nothing but an open state the caller never needs (a select's popup, a tooltip) wraps the kit component once, as `HistoryRangeSelect` and `Tooltip` do.
Several headless children in one component need distinct `key`s.

### Testing

Tests sit next to what they test, as `*.test.ts`, and run with the rest of the repo's in `pnpm test` (Vitest, with `it.effect` from `@effect/vitest`).

- **Logic** goes in a `Story` from `effect/ui/testing`: `Story.make(Component, props)` runs `init`, `s.send(message)` runs `update`, and `s.model`, `s.subscriptions` (by key) and `s.emitted(event)` say what happened.
  Nothing runs: no host, no Subscriptions, no Commands, and no DOM is needed.
  The test fails at the end if an event was emitted that it didn't acknowledge with `s.emitted`, so a story that sends messages and acknowledges nothing proves that none emitted.
  See `history-range-select.test.ts`, `report-sections.test.ts` and `commits-per-month-section.test.ts`.
- **What the view shows** for a message goes in a `Scene`: `commits-per-month-section.scene.test.ts` checks that the kind filter presses the option picked.
  A scene runs only the component under test, so a click on a kit child (a toggle group's button) does nothing there: stand in for the child with `s.childEmit(ToggleGroup, key, event)`, or use an `HtmlPlay` to run the whole tree.
- **What the user sees and does** goes in an `HtmlScene` from `effect/ui/html/testing` (clicks, typing, locators, `expectMount`), and **mounts and other DOM code** in a real `BrowserHost.mountEffect` under `// @vitest-environment happy-dom` with `it.live` (see `measure-width.test.ts` and `track-pointer.test.ts`).
  A stream that calls browser APIs directly runs on its own with those APIs stubbed through `vi.stubGlobal`, as in `frame-ticks.test.ts`.
  happy-dom lays nothing out: stub what the browser would measure.
- Build test data with `dashboardDataOf()` from `shared/dashboard-data-fixture.ts`, overriding what the section under test needs.
- Pure helpers get plain `test(...)` from Vitest, as in the React dashboard.

### Carrying a change over from React

1.  Make the change in the file of the same name here; a new chart goes into its own file under `src/app/`, with its helpers in a folder of the same name.
    Copy the pure helpers it needs from `../dashboard-react` verbatim (with their tests), or apply the same edit to the copies already here.
1.  Where the section already derives the chart's data (`commitsChartsOf`, `dependenciesChartOf`), pass that; derive the rest the same way, with `cachedBy`, rather than in `view`.
1.  Compare with the React dashboard side by side on the same `dashboard.json`, at the same viewport, including hover states and keyboard use.
    Anything that cannot match goes into [Deviations](#deviations-from-the-react-dashboard).

To add a section to the report, write `report-sections/<name>-section.ts` exporting `<name>SectionOf(data)`, and call it from `reportSectionsOf` in `report-sections.ts`, in the React dashboard's order.

## Deviations from the React dashboard

- **No fragments.**
  A view, and a headless component's view closure, returns one node.
  `ReportSections` wraps the sections in a `<div>` (their margins collapse through it, so the layout is unchanged), and each tooltip wraps its trigger and card in a `<span>`.
  `TimeSeriesChart` puts its grid and marks in a `<g>` of their own, where React writes a fragment.
- **The reveal runs on its own clock.**
  React reveals a section per commit inside a transition; here a Subscription advances a counter on each animation frame, or on each turn of a `MessageChannel` task loop while the tab is hidden or a frame is overdue on a shown page.
- **Synchronous re-renders.**
  React defers heavy re-renders (`useDeferredValue`) and dims the stale chart (`StaleOverlay`); Effect UI has no concurrent rendering, so expensive subtrees are memoized with `h.lazy` instead and nothing is ever stale.
  A chart's root is a plain `<div>` where React writes the overlay's two wrappers, and a control press re-shapes a chart and its "View data" table in the same render.
  `SurvivalTimeline` shapes each split and shading on first use and keeps it, so switching back reuses its arrays where React re-shapes them on every switch.
- **`TimeSeriesChart` before its width arrives.**
  Until `MeasureWidth` reports, the chart draws an empty 260px `<svg>` where React draws the marks against a 10px plot; the layout is the same.
- **Inline percentages.**
  Effect UI writes inline styles as a `style` attribute where React sets them through the CSS object model, and Chrome keeps a percentage such as a contributor bar's width at a slightly different precision on the two paths, so bar tips can differ by a few anti-aliased pixels.
- **Calendar day ids.**
  The kit's Tooltip anchors to an element id where Base UI takes the element, so every day's hover target carries an `id`, `calendar-<hash>-<date>`, the hash a short digest of the calendar's `h.id`.
- **Scroll area content.**
  The kit's ScrollArea observes a content element inside the viewport, so the calendar's own `mx-auto flex w-max …` div gains `role="presentation"`, the kit's data attributes and an inline `min-width: fit-content`.
  The native scrollbars are hidden by the kit's inline `scrollbar-width: none` rather than Base UI's `base-ui-disable-scrollbar` class, and the scrollbar's inline `inset-inline-end` falls back to `0px` where Base UI's has no fallback.
- **Tooltip triggers.**
  The kit's trigger part takes only `<button>` and `<a href>`, so the header's link-less dates are buttons styled like the React `<span tabIndex={0}>`.
- **Tooltip positioners are `<div>`s.**
  The kit's positioner and popup parts take only `<div>`, so a tooltip written inside a paragraph (the header's) puts a `<div>` inside a `<p>`.
  The page builds its DOM directly rather than parsing HTML, so nothing moves, and the positioner is hidden or in the top layer.
- **Tooltip exit.**
  The card fades and scales in through `@starting-style`, but closes at once: the kit's Tooltip hides its popover as soon as `open` turns false and has no `holdExit` for an exit transition.
- **Popover placement.**
  The kit writes the tooltip and select positioners next to their triggers in the top layer instead of in a portal on `<body>`; `topLayerResetClass` undoes what they would inherit there.
  It also places them at fractional pixels where Base UI rounds them, so a card (the calendar's day card, say) can sit half a pixel off.
- **Select internals.**
  Base UI writes a hidden `<input>` after the trigger for forms, a redundant `tabindex="0"` on the trigger button, `data-base-ui-focusable` on the popup and its `base-ui-disable-scrollbar` class on the list (which does nothing there: the popup is what scrolls); the kit writes none of these, and marks the value span and each option's text with `data-select-value` and `data-select-item-text` instead.
- **Select highlight.**
  The highlighted option follows the pointer from option to option, as Base UI's does, but the kit highlights an option only as the pointer enters it.
  With the pointer resting on an option, ArrowDown moves the highlight to the next one and leaves it there while the pointer moves within the first; Base UI keeps the highlight on the option under the pointer.
- **Calendar hover on touch.**
  The calendar's days listen to `pointerenter` and its strips to `pointerleave`, where React listens to `mouseenter` and `mouseleave`.
  With a mouse the two behave alike.
  On a touch screen, browsers send `pointerleave` as the finger lifts but emulate the mouse events only after a tap, so a tapped day's tooltip may close at once here and stay open in React.
  This follows from the code and has not been tested on a device.
