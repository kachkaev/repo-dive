/**
 * The commit calendar's day totals, copied from the React
 * `activity-calendar.tsx`: how many commits of each kind a day holds, and
 * which of them the kind filter counts.
 */
import type { ContributorKind } from "../../data.ts";
import type { KindFilter } from "../shared/contributor-kinds.ts";

/** The commits a calendar aggregates — a filtered subset enables per-contributor calendars later. */
export type CalendarCommit = {
  /** ISO timestamp with the author's UTC offset (git `%aI`). */
  readonly date: string;
  /** Author kind; missing in dashboard.json written before per-commit kinds. */
  readonly kind?: ContributorKind | undefined;
  /** At least one AI co-author trailer on the commit. */
  readonly ai: boolean;
};

/** Which author kind the calendar shows; "all" stacks every kind per cell. */
export type CalendarKindFilter = KindFilter;

export type DayTotal = {
  /** Human-authored commits (including the AI-assisted ones). */
  human: number;
  /** Human-authored commits with an AI co-author trailer. */
  humanAi: number;
  bot: number;
  /** Commits authored by an AI agent. */
  agent: number;
};

export const emptyDay: DayTotal = { human: 0, humanAi: 0, bot: 0, agent: 0 };

const totalOf = (day: DayTotal): number => day.human + day.bot + day.agent;

/** The value the active filter maps to a cell's intensity (and stack sum). */
export const filterValueOf = (
  day: DayTotal,
  filter: CalendarKindFilter,
): number =>
  filter === "all"
    ? totalOf(day)
    : filter === "human"
      ? day.human
      : filter === "bot"
        ? day.bot
        : day.agent;

/**
 * Author-local day bucketing: the ISO timestamp carries the author's UTC
 * offset, so its date part is the day the commit was written, in the
 * author's own timezone.
 */
export const dayTotalsOf = (
  commits: readonly CalendarCommit[],
): Map<string, DayTotal> => {
  const dayTotals = new Map<string, DayTotal>();
  for (const commit of commits) {
    const isoDate = commit.date.slice(0, 10);
    const total = dayTotals.get(isoDate) ?? { ...emptyDay };
    const kind = commit.kind ?? "human";
    if (kind === "human") {
      total.human += 1;
      if (commit.ai) {
        total.humanAi += 1;
      }
    } else if (kind === "bot") {
      total.bot += 1;
    } else {
      total.agent += 1;
    }
    dayTotals.set(isoDate, total);
  }
  return dayTotals;
};
