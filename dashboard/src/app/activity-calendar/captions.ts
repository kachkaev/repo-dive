/**
 * What the commit calendar says in words, copied from the React
 * `activity-calendar.tsx`: the range's caption and a hovered day's summary.
 */
import { kindNouns } from "../shared/contributor-kinds.ts";
import {
  type CalendarKindFilter,
  type DayTotal,
  emptyDay,
  filterValueOf,
} from "./day-totals.ts";
import type { Strip } from "./strip-layout.ts";

/**
 * Every count below is the one the calendar is drawing: filtering to bots
 * must not leave the caption quoting a repo-wide total, or a busiest day
 * picked by its bot count described by its (much larger) overall one.
 */
const countPhrase = (day: DayTotal, kindFilter: CalendarKindFilter): string => {
  const total = filterValueOf(day, kindFilter);
  const noun = kindFilter === "all" ? "" : `${kindNouns[kindFilter]} `;
  return `${total} ${noun}${total === 1 ? "commit" : "commits"}`;
};

/** What the count phrase leaves unsaid: the kind split, or just the AI share. */
const detailOf = (day: DayTotal, kindFilter: CalendarKindFilter): string => {
  if (kindFilter !== "all") {
    return kindFilter === "human" && day.humanAi > 0
      ? `${day.humanAi} AI-assisted`
      : "";
  }
  return [
    day.human > 0
      ? `${day.human} human${day.humanAi > 0 ? ` (${day.humanAi} AI-assisted)` : ""}`
      : undefined,
    day.bot > 0 ? `${day.bot} bot` : undefined,
    day.agent > 0 ? `${day.agent} AI agent` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
};

/** What the caption under the strips says about the drawn range. */
export type RangeCaption = {
  rangeSummary: string;
  busiest: { isoDate: string; day: DayTotal } | undefined;
};

export const rangeCaptionOf = (
  strips: readonly Strip[],
  kindFilter: CalendarKindFilter,
): RangeCaption => {
  const rangeTotal: DayTotal = { ...emptyDay };
  let busiest: { isoDate: string; day: DayTotal } | undefined;
  for (const { layout } of strips) {
    for (const cell of layout.cells) {
      if (cell.day === undefined) {
        continue;
      }
      rangeTotal.human += cell.day.human;
      rangeTotal.humanAi += cell.day.humanAi;
      rangeTotal.bot += cell.day.bot;
      rangeTotal.agent += cell.day.agent;
      if (
        filterValueOf(cell.day, kindFilter) >
        filterValueOf(busiest?.day ?? emptyDay, kindFilter)
      ) {
        busiest = { isoDate: cell.isoDate, day: cell.day };
      }
    }
  }
  const rangeDetail = detailOf(rangeTotal, kindFilter);
  return {
    rangeSummary: `${countPhrase(rangeTotal, kindFilter)} in this range${
      rangeDetail ? ` — ${rangeDetail}` : ""
    }`,
    busiest,
  };
};

export const summarize = (
  day: DayTotal,
  kindFilter: CalendarKindFilter,
): string => {
  const detail = detailOf(day, kindFilter);
  return `${countPhrase(day, kindFilter)}${detail ? ` — ${detail}` : ""}`;
};

/** Why a day has no totals — the calendar's own edges, in the reader's terms. */
export const noDataReason = (isoDate: string, minIsoDate: string): string =>
  isoDate < minIsoDate
    ? "Before the first commit"
    : "After this report was generated";
