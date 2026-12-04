import type { DashboardData, Linter } from "../../../data.ts";
import { formatCount } from "../../shared/format.ts";

/**
 * Each linter's color. The loose-ends lines and the most-suppressed rules'
 * bars share it, so one linter reads the same in both charts. oxlint is not
 * green: it would sit next to eslint's red, a pair red-green color blindness
 * merges.
 */
export const linterColors: Readonly<Record<Linter, string>> = {
  eslint: "var(--series-6)",
  oxlint: "var(--series-5)",
};

/** The linters in legend order, which is also the order of a bar's parts. */
const linters: readonly Linter[] = ["eslint", "oxlint"];

/**
 * The color of suppressions no known linter accounts for: all of a rule's in
 * dashboard.json written before the per-linter split, whose totals may mix
 * both linters, and any share of a linter this dashboard does not know yet.
 */
const unsplitColor = "var(--text-muted)";

type TopRule = DashboardData["topRules"][number];

type RuleSegment = {
  key: string;
  value: number;
  color: string;
  title: string;
};

/**
 * A rule's bar, split into its linters' parts left to right in legend order.
 * Whatever no known linter accounts for comes last in a neutral color, so the
 * parts always sum to the rule's total and no linter is credited with it.
 */
export const ruleSegmentsOf = (row: TopRule): RuleSegment[] => {
  const segments = linters.flatMap((linter): RuleSegment[] => {
    const value = row.byLinter?.[linter] ?? 0;
    return value > 0
      ? [
          {
            key: linter,
            value,
            color: linterColors[linter],
            title: `${formatCount(value)} ${linter} disables`,
          },
        ]
      : [];
  });
  const rest =
    row.count - segments.reduce((sum, segment) => sum + segment.value, 0);
  if (rest > 0) {
    segments.push({
      key: "other",
      value: rest,
      color: unsplitColor,
      title:
        segments.length > 0
          ? `${formatCount(rest)} other disables`
          : `${formatCount(rest)} disables`,
    });
  }
  return segments;
};

/**
 * The linters some listed rule was silenced through, in legend order, so a
 * repo on eslint alone gets no oxlint swatch to look for.
 */
export const shownLintersOf = (
  topRules: readonly TopRule[],
): readonly Linter[] =>
  linters.filter((linter) =>
    topRules.some((row) => (row.byLinter?.[linter] ?? 0) > 0),
  );
