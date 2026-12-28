---
name: editing-dashboard
description: Conventions for the dashboard's UI (the React dashboard in dashboard-react/src, and its Effect UI port in dashboard/src, which is the default) — reuse the @ui-primitive shadcn components on Base UI, style through the semantic tokens in styles.css, and follow the repo's interaction conventions. Use for ANY change to markup, styling, or controls in either dashboard, however small — a className tweak counts — and especially when adding a new shadcn/Base UI primitive.
---

# Editing the dashboard UI

The React dashboard's interactive controls are canonical [shadcn](https://ui.shadcn.com) components built on `@base-ui/react`, living in [`dashboard-react/src/app/shared/@ui-primitive/`](../../../dashboard-react/src/app/shared/@ui-primitive).
Reuse them (and the layout primitives) before hand-rolling anything; extend the set by porting more shadcn components the same way (see below).
React-compiler rules live in [editing-react](../editing-react/SKILL.md); file placement in [fractal-tree-file-structure](../fractal-tree-file-structure/SKILL.md).

The semantic color tokens and the interaction conventions below apply to the Effect UI port in [`dashboard/`](../../../dashboard) too, which copies `styles.css` verbatim and renders the same classes.
That port is what `repo-dive` serves by default; the React dashboard is the fallback behind `--ui react`.
Its primitives are `effect/ui/kit` components rather than Base UI ones: see [its README](../../../dashboard/README.md) for how they map.

## What already exists

- `@ui-primitive/`: `select` (Select/SelectTrigger/SelectValue/SelectContent/SelectItem), `toggle-group` (ToggleGroup/ToggleGroupItem, with `toggleVariants` folded in), `scroll-area` (both scrollbars built in — never use raw `overflow-*-auto` for scrollable dashboard content), `tooltip` (Tooltip/TooltipTrigger/TooltipContent, no provider — each trigger sets its own `delay`).
- [`shared/cn.ts`](../../../dashboard-react/src/app/shared/cn.ts): `cn` (tailwind-merge) and `PropsWithPlainClassName`.
- [`primitives.tsx`](../../../dashboard-react/src/app/shared/primitives.tsx): `Section`, `SectionSkeleton`, `StatTile`, `Swatch`, `Legend`, `DataTable`.
- Charts: `time-stack-chart` (area/bar/line), `survival-timeline` (on `time-stack-chart`, with its controls), `diverging-bars`, `bar-list`, `contributor-bars`, `activity-calendar`.

## Semantic color tokens

`styles.css` maps shadcn token names onto the dashboard palette in an `@theme inline` block, so shadcn class names work verbatim and both themes come for free (`prefers-color-scheme` flips the underlying palette vars):

| Token classes                                             | Backed by          |
| --------------------------------------------------------- | ------------------ |
| `background` / `popover`                                  | `--surface-1`      |
| `muted` / `accent`                                        | `--surface-2`      |
| `foreground` / `popover-foreground` / `accent-foreground` | `--text-primary`   |
| `muted-foreground`                                        | `--text-muted`     |
| `border` / `input`                                        | `--grid-line`      |
| `primary` / `ring`                                        | `--series-1`       |
| `primary-foreground`                                      | white, both themes |

Prefer these over raw `-(--var)` arbitrary values in new UI code; chart marks keep using the palette vars (`--series-*`, `--kind-*`) directly.
**Pitfall:** Tailwind v4's bare `border` colors with `currentColor`, not gray — always pair it with a color (`border-border`, `border-input`).

## Porting a new shadcn primitive

Fetch the canonical Base UI variant instead of writing from scratch:

```bash
COMPONENT=popover # the shadcn component to port
gh api "repos/shadcn-ui/ui/contents/apps/v4/registry/bases/base/ui/$COMPONENT.tsx" --jq '.content' | base64 -d
```

Then adapt — every deviation goes in the file's header comment:

- Drop `"use client"` (Vite SPA, no React Server Components); imports are relative with extensions; icons come from `lucide-react` (replace `IconPlaceholder`).
- The `cn-*` utility classes rely on a shadcn stylesheet this repo does not ship; restyle with the classic new-york Tailwind classes on the semantic tokens above.
- Translate Radix state attributes to Base UI's: `data-[state=checked]` → `data-checked`, plus `data-highlighted`, `data-pressed`, `data-disabled`, `data-[starting-style]`/`data-[ending-style]`.
- No default values inside typed destructured parameters (silent React Compiler bail) — resolve with `??` in the body.
- Wrap prop types in `PropsWithPlainClassName<…>`: Base UI's `className` also accepts a state callback, which `cn` does not.
- Spell optional props `foo?: X | undefined` (`exactOptionalPropertyTypes` is on).
- Export only the parts the dashboard uses (knip fails otherwise) and fold single-use helpers into the consumer file, e.g. `toggleVariants` lives in `toggle-group.tsx` until a standalone `Toggle` is needed.
- Base UI is unstyled and positions nothing: absolutely position popups/scrollbars yourself and size scroll thumbs with `--scroll-area-thumb-width`/`-height` (see `scroll-area.tsx`).
  A popup arrow only gets pinned along its edge (one inline `left`/`top`), so nudging it outside the popup and rotating it per `data-side` is on you (see `tooltip.tsx`).

API notes that differ from Radix: `Select` takes `items` (value→label) so `SelectValue` renders labels; `onValueChange` may pass `null` (cleared); `ToggleGroup` deals in string arrays even single-select — ignore the empty array to keep one item always pressed; `Checkbox.onCheckedChange` passes a plain boolean.

## Interaction conventions

- `cursor-pointer` is for links only (pointer = "ctrl+click opens a tab"); buttons, toggles and summaries keep the default cursor.
- Hover states only on elements that respond to a click; a subtle text/underline shift is enough — never add hover feedback to static content (bars, tiles, legends).
- `cn` merges only same-modifier classes, and a variant like `data-[size=sm]:h-8` carries class+attribute specificity that beats any bare utility passed via `className` — override inside the same modifier or not at all.

## Class strings are linted

`eslint-plugin-better-tailwindcss` checks every class string in `dashboard-react/src` and `dashboard/src` against that dashboard's `styles.css`: any finding fails `pnpm lint` (unknown, conflicting or unsorted classes alike), and `pnpm fix:eslint` sorts classes and drops duplicates.
In the React dashboard, it only sees strings in a `className` or `xyzClassName` attribute and in `cn(…)` or `cva(…)` calls, so a class string anywhere else is wrapped in `cn("…")`.
Name a constant, object key or destructured prop that holds classes `…ClassName`: `no-restricted-syntax` then flags a bare string (or a ternary or `&&` branch) assigned to it, and a template literal with substitutions too; an empty string is left alone.
Values in a lookup table under other keys and strings returned from a helper are wrapped in `cn("…")` by hand, since nothing enforces it there.
A lone string in an attribute stays bare (`className="…"`, not `className={cn("…")}`), and an attribute that mixes values uses `cn(a, "…")` rather than a template literal; `no-restricted-syntax` flags both.

In the Effect UI dashboard, it only sees strings in the arguments of a `.class(…)` builder call (a lone string, a ternary branch, the right of `&&` or `??`), of `cn(…)` or `Html.classNames(…)`, and of `classList` methods in imperative DOM code, so a class string anywhere else is wrapped in `cn("…")`.
That `cn` ([`app/shared/cn.ts`](../../../dashboard/src/app/shared/cn.ts)) is Effect UI's `classNames`: it joins and does not run tailwind-merge, so classes are written out already merged, as the React DOM renders them, and `pnpm fix:eslint` then sorts a pasted React string.
Since neither `cn` nor `.class(…)` merges, the classes in their separate arguments must not compete: the linter checks each string on its own, and nothing catches a conflict between two of them.
Name what holds classes `class` or `…Class`, after `.class(…)`, never `className`: an option (`{ class: cn("…") }`, `contentClass`, `triggerClass`), a constant, an object key or a destructured prop.
`no-restricted-syntax` then flags a bare string or a template literal with substitutions declared, assigned or defaulted to it, however deep in ternary branches, `&&` / `||` / `??` operands, `as` / `satisfies` casts or a lookup table's values, and a template literal with substitutions inside `cn(…)` in either dashboard.
It also flags `.attr("class", …)` and `setAttribute("class", …)` unless the value is a `cn(…)` (as in a `Locator.attr("class", cn("…"))` query), and an assignment to `className`.
A lookup table not named `…Class`, a helper's return value and an array joined into a class string are wrapped in `cn("…")` by hand, since nothing enforces it there.
`.class(…)` joins its arguments and appends to the classes of an earlier `.class(…)` on the same element (`.attr("class", …)` replaces them), so a mixed value is passed as separate arguments (`.class(scrollArrowClass, "top-0")`): `no-restricted-syntax` flags a template literal with substitutions in them, and a `cn(…)` passed straight to `.class(…)`.
The `lucide` and `visx-*` marker classes the React dashboard's libraries render are exempt from `no-unknown-classes`.

## Verifying

`pnpm build:dashboard-react` runs React Compiler (production build only — the dev server does not); if a component misbehaves, check for a silent bail with the logger recipe in [editing-react](../editing-react/SKILL.md).
To eyeball changes, serve a built dashboard against any indexed repo (`node dist/cli.js dashboard --repo <path>`), or copy a `dashboard.json` into `dashboard/public/` or `dashboard-react/public/` and run `pnpm dev:dashboard` or `pnpm dev:dashboard-react`.
