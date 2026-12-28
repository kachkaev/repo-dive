/**
 * Everything the commit calendar draws, put together from the pure logic in
 * the files next to this one. What the React component derives on every render
 * is cached here per input ({@link calendarOf}), so the chart's view gets the
 * same objects back on every render and can hand them to `h.lazy`.
 */
import type { DaySpan, HistoryRange } from "../shared/history-range.ts";
import { type RangeCaption, rangeCaptionOf } from "./captions.ts";
import {
  type CalendarCommit,
  type CalendarKindFilter,
  type DayTotal,
  dayTotalsOf,
} from "./day-totals.ts";
import { levelOfFor } from "./intensity-levels.ts";
import {
  type Cell,
  type Strip,
  stripsOf,
  type WeekStart,
} from "./strip-layout.ts";

/**
 * Everything the calendar draws for one set of props, worked out once: the
 * React component derives it on every render, and here the same objects come
 * back for the same inputs, so the strips can be memoized on them.
 */
export type CalendarView = {
  strips: readonly Strip[];
  levelOf: (value: number) => number;
  caption: RangeCaption;
  /** Each drawn cell by its date, for the hovered day's tooltip. */
  cellsByIsoDate: ReadonlyMap<string, Cell>;
};

/** A small per-key cache: the calendar re-renders with few distinct inputs. */
const memo = <A>(cache: Map<string, A>, key: string, compute: () => A): A => {
  const hit = cache.get(key);
  if (hit !== undefined) {
    return hit;
  }
  if (cache.size >= 32) {
    cache.clear();
  }
  const value = compute();
  cache.set(key, value);
  return value;
};

type CommitsCache = {
  dayTotals: Map<string, DayTotal>;
  levelScales: Map<string, (value: number) => number>;
  strips: Map<
    string,
    { strips: Strip[]; cellsByIsoDate: ReadonlyMap<string, Cell> }
  >;
  views: Map<string, CalendarView>;
};

const caches = new WeakMap<readonly CalendarCommit[], CommitsCache>();

export const calendarOf = (
  commits: readonly CalendarCommit[],
  historyDays: DaySpan,
  weekStartsOn: WeekStart,
  range: HistoryRange,
  kindFilter: CalendarKindFilter,
): CalendarView => {
  let cache = caches.get(commits);
  if (cache === undefined) {
    cache = {
      dayTotals: dayTotalsOf(commits),
      levelScales: new Map(),
      strips: new Map(),
      views: new Map(),
    };
    caches.set(commits, cache);
  }
  const { dayTotals } = cache;
  const stripsKey = `${historyDays.first}|${historyDays.last}|${weekStartsOn}|${range}`;
  return memo(cache.views, `${stripsKey}|${kindFilter}`, () => {
    const { strips, cellsByIsoDate } = memo(cache.strips, stripsKey, () => {
      const laidOut = stripsOf(dayTotals, historyDays, weekStartsOn, range);
      return {
        strips: laidOut,
        cellsByIsoDate: new Map(
          laidOut.flatMap(({ layout }) =>
            layout.cells.map((cell) => [cell.isoDate, cell] as const),
          ),
        ),
      };
    });
    return {
      strips,
      levelOf: memo(cache.levelScales, kindFilter, () =>
        levelOfFor(dayTotals, kindFilter),
      ),
      caption: rangeCaptionOf(strips, kindFilter),
      cellsByIsoDate,
    };
  });
};
