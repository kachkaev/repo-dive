/**
 * How strongly the commit calendar draws a day, copied from the React
 * `activity-calendar.tsx`: a count's intensity level, and each level's opacity.
 */
import {
  type CalendarKindFilter,
  type DayTotal,
  filterValueOf,
} from "./day-totals.ts";

/**
 * Zero + four intensity steps. A cell's kind segments keep their full colors;
 * the day's commit volume fades the whole stack toward the surface via group
 * opacity — the same "less is closer to the background" reading as before,
 * one mechanism for any number of segments.
 */
export const levelOpacities = [0, 0.3, 0.55, 0.78, 1];

/**
 * Intensity thresholds are quartiles of nonzero daily counts over the WHOLE
 * history, computed per filter — switching ranges never recolors a day, and
 * each kind gets its own max so bot bursts don't flatten the human view.
 */
export const levelOfFor = (
  dayTotals: ReadonlyMap<string, DayTotal>,
  kindFilter: CalendarKindFilter,
): ((value: number) => number) => {
  const nonzero = dayTotals
    .values()
    .map((total) => filterValueOf(total, kindFilter))
    .filter((value) => value > 0)
    .toArray()
    .toSorted((left, right) => left - right);
  const quartile = (share: number): number =>
    nonzero[Math.floor(share * (nonzero.length - 1))] ?? 0;
  const thresholds = [quartile(0.25), quartile(0.5), quartile(0.75)];
  return (value) =>
    value <= 0
      ? 0
      : 1 + thresholds.filter((threshold) => value > threshold).length;
};
