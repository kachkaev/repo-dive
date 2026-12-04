import { formatCount } from "./shared/format.ts";

/**
 * A ranked list of labeled counts (top rules), read number first: each item is
 * its count, its label, and a thin bar beneath the label on a scale shared by
 * the whole list. Labels wrap rather than truncate, since a rule name cut short
 * can hide which plugin it belongs to. On wider screens the list flows into
 * two columns, down the first and then the second, so the ranking still reads
 * top to bottom.
 */
export function BarList({
  items,
  color,
}: {
  items: Array<{
    /** Stable, unique React key; labels aren't guaranteed unique. */
    id: string;
    label: string;
    value: number;
    href?: string | undefined;
    /** Per-item bar color (e.g. a contributor-kind color); wins over `color`. */
    color?: string | undefined;
    /**
     * Splits the bar into stacked parts, left to right, that sum to `value`
     * (e.g. a rule's suppressions per linter). Wins over both colors.
     */
    segments?:
      | Array<{
          /** Stable, unique within its item. */
          key: string;
          value: number;
          color: string;
          /** The browser's own tooltip for the part, e.g. its count spelled out. */
          title?: string | undefined;
        }>
      | undefined;
  }>;
  color?: string;
}) {
  if (items.length === 0) {
    return <p className="text-sm text-(--text-muted)">Nothing to show.</p>;
  }

  // Resolved here rather than as a destructuring default: React Compiler bails
  // on a default value inside a typed destructured parameter (see editing-react
  // skill).
  const barColor = color ?? "var(--series-1)";
  const max = Math.max(...items.map((item) => item.value), 1);

  return (
    <ul className="gap-x-10 sm:columns-2">
      {items.map((item) => (
        // `py-1` rather than a margin, so a column break never strands a gap
        // at the top of the second column
        <li
          key={item.id}
          className="grid break-inside-avoid grid-cols-[2.5rem_minmax(0,1fr)] gap-x-2.5 py-1"
        >
          <span className="text-right text-sm font-medium tabular-nums">
            {formatCount(item.value)}
          </span>
          <span className="self-center font-mono text-xs wrap-anywhere text-(--text-secondary)">
            {item.href ? (
              <a
                href={item.href}
                target="_blank"
                rel="noreferrer"
                className="hover:text-(--text-primary) hover:underline"
              >
                {item.label}
              </a>
            ) : (
              item.label
            )}
          </span>
          <span className="relative col-start-2 mt-1 h-1.5 rounded-xs bg-(--surface-2)">
            {/* Each part grows from a zero basis in proportion to its value,
                so the parts split the bar's width exactly; a 1px gap keeps two
                neighbors apart when their colors sit close. */}
            <span
              className="absolute inset-y-0 left-0 flex gap-px overflow-hidden rounded-xs opacity-90"
              style={{
                width: `${Math.max(0.5, (item.value / max) * 100)}%`,
              }}
            >
              {(item.segments?.length
                ? item.segments
                : [
                    {
                      key: "value",
                      value: item.value,
                      color: item.color ?? barColor,
                      title: undefined,
                    },
                  ]
              ).map((segment) => (
                <span
                  key={segment.key}
                  title={segment.title}
                  className="basis-0"
                  style={{ flexGrow: segment.value, background: segment.color }}
                />
              ))}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}
