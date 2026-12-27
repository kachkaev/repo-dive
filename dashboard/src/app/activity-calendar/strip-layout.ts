/**
 * Where the commit calendar draws each day, copied from the React
 * `activity-calendar.tsx`: the month strips a range lays out, their cells and
 * labels, and the grid's dimensions.
 */
import { formatMonth } from "../shared/format.ts";
import type { DaySpan, HistoryRange } from "../shared/history-range.ts";
import { type DayTotal, emptyDay } from "./day-totals.ts";

export type WeekStart = "monday" | "sunday";

const dayMs = 86_400_000;
export const binSize = 12;
export const cellSize = 10;
export const marginLeft = 20;
export const marginTop = 16;
/** Horizontal breathing room between months — makes month boundaries readable. */
const gapColumns = 2;

/**
 * Two letters: the grid is 10px cells, so the gutter should not cost more —
 * and seven labels stacked in weekday order carry each other. Everywhere a
 * weekday stands alone next to a date it is spelled out in full instead.
 */
export const dayLabels: Record<WeekStart, string[]> = {
  monday: ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"],
  sunday: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
};

/** UTC midnight for an ISO `YYYY-MM-DD` — calendar math never touches the viewer's timezone. */
const msOfIsoDate = (isoDate: string): number => {
  const [year, month, day] = isoDate.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
};

const isoDateOfMs = (ms: number): string =>
  new Date(ms).toISOString().slice(0, 10);

/** ISO `YYYY-MM` for the month `offset` months after (or before) `isoMonth`. */
const shiftMonth = (isoMonth: string, offset: number): string => {
  const [year, month] = isoMonth.split("-").map(Number);
  const shifted = new Date(
    Date.UTC(year ?? 1970, (month ?? 1) - 1 + offset, 1),
  );
  return shifted.toISOString().slice(0, 7);
};

const monthsOfYear = (year: number): string[] =>
  Array.from(
    { length: 12 },
    (_, index) => `${year}-${String(index + 1).padStart(2, "0")}`,
  );

/** `count` consecutive months ending with (and including) `lastMonth`. */
const monthsEndingAt = (lastMonth: string, count: number): string[] =>
  Array.from({ length: count }, (_, index) =>
    shiftMonth(lastMonth, index - (count - 1)),
  );

export type Cell = {
  isoDate: string;
  column: number;
  row: number;
  /** Undefined outside the covered range — a day the calendar knows nothing about. */
  day: DayTotal | undefined;
};

export type StripLayout = {
  cells: Cell[];
  /** Column each month's label is drawn at. */
  monthLabels: Array<{ isoMonth: string; column: number }>;
  columnCount: number;
};

/**
 * Lays out one horizontal strip of months: GitHub-style week columns, with
 * {@link gapColumns} empty columns inserted at each month boundary (a week
 * spanning two months splits across the gap). Days outside
 * [`minIsoDate`, `maxIsoDate`] — before the first commit or after the data was
 * generated — get a cell with no totals, drawn as an outline: "we have no data
 * for this day" has to read differently from both "zero commits" and the void
 * between months.
 */
export const layOutStrip = (
  months: string[],
  dayTotals: ReadonlyMap<string, DayTotal>,
  minIsoDate: string,
  maxIsoDate: string,
  weekStartsOn: WeekStart,
): StripLayout => {
  const ordinalOfMonth = new Map(
    months.map((isoMonth, index) => [isoMonth, index]),
  );
  const firstMonth = months[0] ?? "1970-01";
  const startMs = msOfIsoDate(`${firstMonth}-01`);
  const endExclusiveMs = msOfIsoDate(
    `${shiftMonth(months.at(-1) ?? firstMonth, 1)}-01`,
  );
  const firstDow = weekStartsOn === "monday" ? 1 : 0;
  const rowOfMs = (ms: number): number =>
    (new Date(ms).getUTCDay() - firstDow + 7) % 7;
  // Monday (or Sunday) of the week containing the strip's first day.
  const weekZeroMs = startMs - rowOfMs(startMs) * dayMs;

  const cells: Cell[] = [];
  const monthLabels: Array<{ isoMonth: string; column: number }> = [];
  let columnCount = 0;
  for (let ms = startMs; ms < endExclusiveMs; ms += dayMs) {
    const isoDate = isoDateOfMs(ms);
    const isoMonth = isoDate.slice(0, 7);
    const week = Math.floor((ms - weekZeroMs) / (dayMs * 7));
    const column = week + (ordinalOfMonth.get(isoMonth) ?? 0) * gapColumns;
    const row = rowOfMs(ms);
    columnCount = Math.max(columnCount, column + 1);
    if (isoDate.endsWith("-01")) {
      // A month whose 1st is not on the week's first day only fills the bottom
      // of its opening column, leaving the label hovering over the gap that
      // precedes it. One column right, and it sits above the month's own days.
      monthLabels.push({ isoMonth, column: row === 0 ? column : column + 1 });
    }
    const covered = isoDate >= minIsoDate && isoDate <= maxIsoDate;
    cells.push({
      isoDate,
      column,
      row,
      day: covered ? (dayTotals.get(isoDate) ?? emptyDay) : undefined,
    });
  }
  return { cells, monthLabels, columnCount };
};

export type Strip = { title: string; layout: StripLayout };

/** Newest strip first, so the most recent activity needs no scrolling. */
export const stripsOf = (
  dayTotals: ReadonlyMap<string, DayTotal>,
  historyDays: DaySpan,
  weekStartsOn: WeekStart,
  range: HistoryRange,
): Strip[] => {
  const minIsoDate = historyDays.first;
  const maxIsoDate = historyDays.last;
  const anchorMonth = maxIsoDate.slice(0, 7);
  const anchorYear = Number(anchorMonth.slice(0, 4));
  const firstYear = Number(minIsoDate.slice(0, 4));

  const strips: Array<{ title: string; months: string[] }> = [];
  switch (range) {
    case "last-12-months": {
      const months = monthsEndingAt(anchorMonth, 12);
      strips.push({
        title: `${formatMonth(months[0] ?? anchorMonth)} — ${formatMonth(anchorMonth)}`,
        months,
      });
      break;
    }
    case "this-year": {
      strips.push({
        title: String(anchorYear),
        months: monthsOfYear(anchorYear),
      });
      break;
    }
    case "all-years": {
      for (let year = anchorYear; year >= firstYear; year -= 1) {
        strips.push({ title: String(year), months: monthsOfYear(year) });
      }
      break;
    }
    default: {
      // "last-<n>-years" for any n the range select offers (5, 10, 15, …);
      // anything else is a single "year-<n>" entry.
      const lastYears = /^last-(\d+)-years$/.exec(range)?.[1];
      if (lastYears !== undefined) {
        for (
          let year = anchorYear;
          year > anchorYear - Number(lastYears);
          year -= 1
        ) {
          if (year >= firstYear) {
            strips.push({ title: String(year), months: monthsOfYear(year) });
          }
        }
        break;
      }
      const year = Number(range.slice("year-".length));
      strips.push({ title: String(year), months: monthsOfYear(year) });
    }
  }

  return strips.map((strip) => ({
    title: strip.title,
    layout: layOutStrip(
      strip.months,
      dayTotals,
      minIsoDate,
      maxIsoDate,
      weekStartsOn,
    ),
  }));
};
