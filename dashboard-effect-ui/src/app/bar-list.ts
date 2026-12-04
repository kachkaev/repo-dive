import type { Html } from "effect/ui/html";

import { formatCount } from "./shared/format.ts";

export type BarListItem = {
  /** Stable, unique element key; labels aren't guaranteed unique. */
  id: string;
  label: string;
  value: number;
  href?: string | undefined;
  /** The browser's own tooltip for the whole row, e.g. its split spelled out. */
  title?: string | undefined;
  /** Per-item bar color (e.g. a contributor-kind color); wins over `color`. */
  color?: string | undefined;
  /**
   * Splits the bar into stacked parts, left to right, that sum to `value`
   * (e.g. a rule's suppressions per linter). Wins over both colors.
   */
  segments?: readonly BarListSegment[] | undefined;
};

type BarListSegment = {
  /** Stable, unique within its item. */
  key: string;
  value: number;
  color: string;
  /** The browser's own tooltip for the part, e.g. its count spelled out. */
  title?: string | undefined;
};

/**
 * A ranked list of labeled counts (top rules), read number first: each item is
 * its count, its label, and a thin bar beneath the label on a scale shared by
 * the whole list. Labels wrap rather than truncate, since a rule name cut short
 * can hide which plugin it belongs to. Past ten items, from medium screens
 * up, the list flows into two columns, down the first and then the second, so the ranking still reads
 * top to bottom.
 *
 * A view function rather than a component: like its React counterpart it
 * holds no state. Hovering is all CSS — a linked label shifts its color and
 * gains an underline (`hover:` classes). Charts that track the pointer
 * themselves are components; see the README.
 */
export const BarList = <M>(
  h: Html.H<M>,
  options: {
    readonly items: readonly BarListItem[];
    readonly color?: string | undefined;
  },
) => {
  const { items } = options;
  if (items.length === 0) {
    return h.p
      .class("text-sm text-(--text-muted)")
      .children("Nothing to show.");
  }

  const barColor = options.color ?? "var(--series-1)";
  const max = Math.max(...items.map((item) => item.value), 1);
  // Every count gets the widest one's room and no more, so the counts line up
  // without leaving a gutter wider than two digits need
  const countWidth = `${Math.max(...items.map((item) => formatCount(item.value).length))}ch`;

  // A short list stays in one column: split in two, it would read as two lists
  return h.ul
    .class(items.length > 10 ? "md:columns-2 md:gap-x-8" : undefined)
    .children(
      items.map((item) =>
        h.li
          .key(item.id)
          .attr("title", item.title)
          // Padding rather than margins keeps the spacing inside each item, so
          // both columns start flush
          .class(
            "grid break-inside-avoid grid-cols-[auto_minmax(0,1fr)] items-baseline gap-x-2.5 py-1.5",
          )
          .children(
            h.span
              .class("text-right text-sm font-medium tabular-nums")
              .style({ width: countWidth })
              .children(formatCount(item.value)),
            h.span
              .class("font-mono text-xs wrap-anywhere text-(--text-secondary)")
              .children(
                item.href
                  ? h.a
                      .attrs({
                        href: item.href,
                        target: "_blank",
                        rel: "noreferrer",
                      })
                      .class("hover:text-(--text-primary) hover:underline")
                      .children(item.label)
                  : item.label,
              ),
            h.span
              .class(
                "relative col-start-2 mt-0.5 h-1.5 rounded-xs bg-(--surface-2)",
              )
              .children(
                // Each part grows from a zero basis in proportion to its value,
                // so the parts split the bar's width exactly; a 1px gap keeps
                // two neighbors apart when their colors sit close.
                h.span
                  .class(
                    "absolute inset-y-0 left-0 flex gap-px overflow-hidden rounded-xs opacity-90",
                  )
                  .style({
                    width: `${Math.max(0.5, (item.value / max) * 100)}%`,
                  })
                  .children(
                    (item.segments?.length
                      ? item.segments
                      : [
                          {
                            key: "value",
                            value: item.value,
                            color: item.color ?? barColor,
                            title: undefined,
                          },
                        ]
                    ).map((segment) =>
                      h.span
                        .key(segment.key)
                        .class("basis-0")
                        .attr("title", segment.title)
                        .style({
                          flexGrow: String(segment.value),
                          background: segment.color,
                        }),
                    ),
                  ),
              ),
          ),
      ),
    );
};
