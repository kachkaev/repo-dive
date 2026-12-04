---
name: editing-react
description: Conventions for editing the React dashboard's code (dashboard-react/src), the fallback behind --ui react. The Vite build runs React Compiler, so components must NOT add manual useMemo, useCallback, or React.memo. Use when editing or reviewing dashboard components, hooks, or the visx charts.
---

# Editing React code (the React dashboard)

The React dashboard (`dashboard-react/src`) is the only React in this repo.
It is the fallback behind `--ui react`: the default dashboard is its Effect UI port in [`dashboard-effect-ui/`](../../../dashboard-effect-ui), so a change here is carried over there (see [its README](../../../dashboard-effect-ui/README.md)).
Its Vite build runs **React Compiler** — wired in [`dashboard-react/vite.config.ts`](../../../dashboard-react/vite.config.ts) via `reactCompilerPreset()` — so the compiler auto-memoizes every component and hook at build time.

## Don't add manual memoization

**Do not write `useMemo`, `useCallback`, or `React.memo`.**
The compiler already memoizes derived values, callbacks, and JSX elements on their reactive inputs — manual memoization is redundant noise, and hand-written dependency arrays drift out of sync and can fight the compiler.

Write derived values as plain expressions or statements in the component body:

```tsx
// ✅ compiler memoizes this on `points` / `seriesKeys`
const rows = points.map((point) => shapeRow(point, seriesKeys));

// ❌ don't — the compiler already does exactly this
const rows = useMemo(() => points.map(...), [points, seriesKeys]);
```

For a value that needs a guard, use a ternary (a component body can't hold a bare early `return` mid-way), or lift the branch into the JSX:

```tsx
const chart = data.length === 0 ? undefined : buildChart(data);
```

`useState`, `useEffect`, `useRef`, and the custom hooks in [`dashboard-react/src/app/shared`](../../../dashboard-react/src/app/shared) are still used normally — only the _memoization_ hooks are unnecessary.

## Why this matters for the charts

The charts ([`time-stack-chart.tsx`](../../../dashboard-react/src/app/time-stack-chart.tsx), [`diverging-bars.tsx`](../../../dashboard-react/src/app/diverging-bars.tsx)) track hover state that updates on every `mousemove`.
Each update re-renders the component, and the compiler makes that re-render cheap by memoizing the derived data and scales on their inputs.
Adding a `useMemo` back doesn't help — the compiler already does it.
But memoizing the _data_ is not enough to stop the expensive area/bar shapes from reconciling on every hover; that needed a structural split (see the last section).
Both are load-bearing.

## Keep components compilable

The compiler only optimizes code that follows the Rules of React.
Keep render pure: no mutating props or state during render, no reading/writing refs during render, call hooks unconditionally at the top level.
If a specific component ever genuinely must opt out, add the `"use no memo"` directive as its first statement — but that should be rare and comes with a comment explaining why.

## Patterns that silently bail the compiler

`panicThreshold` defaults to `"none"`, so when the compiler can't handle a component it **skips it silently** — the build still passes, but that component gets no memoization at all (and with its `useMemo`s already removed, it ends up _slower_ than before).
React Compiler 1.0 bails on these; avoid them:

- **A default value inside a typed destructured parameter** — `function C({ color = "red" }: { color?: string })`. Destructure without the default and resolve it in the body: `const c = color ?? "red";`.
- **Logical-assignment operators** `??=`, `||=`, `&&=` — use a plain assignment: `obj[k] = obj[k] ?? {}` instead of `obj[k] ??= {}`.
- **A logical expression (`??`, `&&`, `||`) inside a ternary's test** — hoist it into a named `const` first.

The compiler runs in the **production build** (`vite build`, what the `repo-dive dashboard` CLI serves), **not** the Vite dev server.
To check what actually compiled, temporarily pass a logger and rebuild:

```ts
babel({
  presets: [
    reactCompilerPreset({
      logger: {
        logEvent(file, e) {
          console.log(e.kind, e.fnName);
        },
      },
    }),
  ],
});
```

Every component should log `CompileSuccess`; a `CompileError` marks a bail.

## `CompileSuccess` is not enough: fused memo scopes

A component can compile cleanly — and pass the react-hooks lint rules, which only catch Rules-of-React violations — yet recompute everything on every hover: the compiler **fuses** values into one memo scope keyed on the hot state.
Causes seen in `TimeSeriesChart` (~30 ms/frame until fixed):

- **Opaque calls near hot-state code** — `bisectDate.center(rows, hoverMs)`, `xScale(crosshairMs)`: the call "may mutate" its argument/receiver, extending its range into hover-reactive code, and overlapping ranges merge scopes. Inline the logic as plain reads, or move the call into a hover-scoped child (`CrosshairLine`, `HoverTooltip`).
- **A mid-body early return** — merges one scope around everything it spans; guard right after the hooks instead.
- **`rows.at(-1)`** — unknown array methods count as potential mutations; index instead.

Diagnose by building with `minify: false` and reading the `if ($[n] !== …)` guard above the value in `dist/dashboard-react/assets/index-*.js`: hot state in the dep list means the scope is fused.
Verify fixes with a temporary render counter on the marks component — a `useEffect` with no dependency array, so it fires on every render.

## Isolating a subtree that must not re-render on hover/interaction

Memoizing a component's _data_ does not stop its expensive DOM from re-rendering when the component re-renders for unrelated state.
The compiler skips re-rendering a child **element** only when that element's props don't depend on the changing state.
So when an expensive subtree (the stacked areas/bars) lives in the same parent as something that changes constantly (the hover crosshair), the whole parent — shapes included — rebuilds on every mouse move.

The fix is structural: pull the static marks into their own component whose props are all hover-independent.
The compiler then memoizes that element, and moving the cursor (which only touches the crosshair/tooltip) reuses it so React skips the shapes.
This is exactly what [`ChartMarks`](../../../dashboard-react/src/app/time-stack-chart.tsx) does — keep hover state (`hoverMs`, crosshair, tooltip) out of its props.
