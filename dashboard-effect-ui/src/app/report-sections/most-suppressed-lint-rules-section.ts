import type { DashboardData } from "../../data.ts";
import { BarList } from "../bar-list.ts";
import { cn } from "../shared/cn.ts";
import { Legend, Section, type SectionHeading } from "../shared/primitives.ts";
import { linterColors, linters } from "./shared/linters.ts";
import type { ReportSection } from "./shared/report-section.ts";

/**
 * Rules in dashboard.json written before the per-linter split carry a total
 * that may mix both linters, so their bars take a color neither one owns.
 */
const unsplitColor = "var(--text-muted)";

export const mostSuppressedLintRulesSectionOf = (
  data: DashboardData,
): ReportSection | undefined => {
  if (data.topRules.length === 0) {
    return undefined;
  }
  const heading: SectionHeading = {
    id: "most-suppressed-eslint-rules",
    title: "Most-suppressed lint rules",
    subtitle:
      "at the latest commit; (all) = blanket disables without a rule list",
    // The id predates oxlint counting and stays, so configs annotating it keep working
    annotation:
      data.config?.charts?.annotations?.["most-suppressed-eslint-rules"],
  };
  // Only the linters some listed rule was silenced through, so a repo on
  // eslint alone gets no oxlint swatch to look for
  const shownLinters = linters.filter((linter) =>
    data.topRules.some((row) => (row.byLinter?.[linter] ?? 0) > 0),
  );
  return {
    id: "most-suppressed-eslint-rules",
    skeleton: heading,
    view: (h, key) =>
      Section(h, {
        ...heading,
        children: [
          BarList(h, {
            items: data.topRules.map((row) => {
              const { byLinter } = row;
              return {
                id: row.rule,
                label: row.rule,
                value: row.count,
                color: unsplitColor,
                segments: byLinter
                  ? linters
                      .filter((linter) => (byLinter[linter] ?? 0) > 0)
                      .map((linter) => ({
                        key: linter,
                        value: byLinter[linter] ?? 0,
                        color: linterColors[linter],
                      }))
                  : undefined,
              };
            }),
          }),
          shownLinters.length > 0
            ? Legend(h, {
                items: shownLinters.map((linter) => ({
                  label: `${linter} disables`,
                  color: linterColors[linter],
                })),
                marginClass: cn("mt-3"),
              })
            : undefined,
        ],
      }).key(key),
  };
};
