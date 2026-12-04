import type { DashboardData } from "../../data.ts";
import { BarList } from "../bar-list.ts";
import { cn } from "../shared/cn.ts";
import { Legend, Section, type SectionHeading } from "../shared/primitives.ts";
import {
  linterColors,
  ruleSegmentsOf,
  shownLintersOf,
} from "./shared/linters.ts";
import type { ReportSection } from "./shared/report-section.ts";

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
  const shownLinters = shownLintersOf(data.topRules);
  return {
    id: "most-suppressed-eslint-rules",
    skeleton: heading,
    view: (h, key) =>
      Section(h, {
        ...heading,
        children: [
          BarList(h, {
            items: data.topRules.map((row) => {
              const segments = ruleSegmentsOf(row);
              return {
                id: row.rule,
                label: row.rule,
                value: row.count,
                // The whole split on the row too: a thin bar's parts make a
                // small target to hover
                title: `${row.rule}: ${segments.map((segment) => segment.title).join(", ")}`,
                segments,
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
