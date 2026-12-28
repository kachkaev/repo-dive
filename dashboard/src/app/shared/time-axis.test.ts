import { expect, test } from "@effect/vitest";

import { monthBucketMs, timeAxisTicks } from "./time-axis.ts";

const labelsOf = (options: Parameters<typeof timeAxisTicks>[0]) =>
  timeAxisTicks(options).map((tick) => tick.label);

/** The labels of an axis over monthly buckets, `YYYY-MM` to `YYYY-MM`. */
const monthlyLabelsOf = (first: string, last: string, widthPx: number) =>
  labelsOf({
    startMs: monthBucketMs(first),
    endMs: monthBucketMs(last),
    pointUnit: "month",
    widthPx,
  });

test("timeAxisTicks never ticks finer than a monthly point", () => {
  expect(monthlyLabelsOf("2026-07", "2026-10", 900)).toStrictEqual([
    "Jul 2026",
    "Aug",
    "Sep",
    "Oct",
  ]);
});

test("timeAxisTicks puts the ticks of monthly points on their buckets", () => {
  expect(
    timeAxisTicks({
      startMs: monthBucketMs("2026-07"),
      endMs: monthBucketMs("2026-09"),
      pointUnit: "month",
      widthPx: 900,
    }).map((tick) => tick.valueMs),
  ).toStrictEqual(["2026-07", "2026-08", "2026-09"].map(monthBucketMs));
});

test("timeAxisTicks names the year on the first tick and wherever it changes", () => {
  expect(monthlyLabelsOf("2025-11", "2026-02", 900)).toStrictEqual([
    "Nov 2025",
    "Dec",
    "Jan 2026",
    "Feb",
  ]);
});

test("timeAxisTicks takes a coarser step on a narrower axis", () => {
  expect(monthlyLabelsOf("2026-01", "2026-12", 900)).toStrictEqual([
    "Jan 2026",
    "Mar",
    "May",
    "Jul",
    "Sep",
    "Nov",
  ]);
  expect(monthlyLabelsOf("2026-01", "2026-12", 300)).toStrictEqual([
    "Jan 2026",
    "Jul",
  ]);
});

test("timeAxisTicks stops at eight ticks however wide the axis", () => {
  expect(monthlyLabelsOf("2026-01", "2026-08", 3000)).toHaveLength(8);
  // Nine months take the two-month step.
  expect(monthlyLabelsOf("2026-01", "2026-09", 3000)).toStrictEqual([
    "Jan 2026",
    "Mar",
    "May",
    "Jul",
    "Sep",
  ]);
});

test("timeAxisTicks lands multi-year steps on round years", () => {
  expect(monthlyLabelsOf("2001-03", "2026-03", 900)).toStrictEqual([
    "2005",
    "2010",
    "2015",
    "2020",
    "2025",
  ]);
});

test("timeAxisTicks starts the weeks of daily points on Sundays", () => {
  const ticks = timeAxisTicks({
    startMs: Date.UTC(2026, 1, 25),
    endMs: Date.UTC(2026, 3, 6),
    pointUnit: "day",
    widthPx: 900,
  });
  expect(ticks.map((tick) => tick.label)).toStrictEqual([
    "Mar 1, 2026",
    "Mar 8",
    "Mar 15",
    "Mar 22",
    "Mar 29",
    "Apr 5",
  ]);
  expect(ticks[0]?.valueMs).toBe(Date.UTC(2026, 2, 1));
});

test("timeAxisTicks starts the months of daily points on their first day", () => {
  expect(
    timeAxisTicks({
      startMs: Date.UTC(2026, 0, 10),
      endMs: Date.UTC(2026, 3, 20),
      pointUnit: "day",
      widthPx: 400,
    }),
  ).toStrictEqual([
    { valueMs: Date.UTC(2026, 1, 1), label: "Feb 2026" },
    { valueMs: Date.UTC(2026, 2, 1), label: "Mar" },
    { valueMs: Date.UTC(2026, 3, 1), label: "Apr" },
  ]);
});

test("timeAxisTicks crowds the axis rather than leaving it unlabelled", () => {
  // Monday to Friday: every other day is a tick too many for the width, and
  // no Sunday or first of a month falls in the span.
  expect(
    labelsOf({
      startMs: Date.UTC(2026, 2, 2),
      endMs: Date.UTC(2026, 2, 6),
      pointUnit: "day",
      widthPx: 90,
    }),
  ).toStrictEqual(["Mar 2, 2026", "Mar 4", "Mar 6"]);
});

test("timeAxisTicks names the middle of a span that crosses no boundary", () => {
  expect(
    timeAxisTicks({
      startMs: Date.UTC(2026, 2, 3, 10),
      endMs: Date.UTC(2026, 2, 3, 12),
      pointUnit: "day",
      widthPx: 900,
    }),
  ).toStrictEqual([
    { valueMs: Date.UTC(2026, 2, 3, 11), label: "Mar 3, 2026" },
  ]);
});
