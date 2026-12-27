import { expect, test } from "@effect/vitest";

import { layOutStrip, stripsOf } from "./strip-layout.ts";

test("layOutStrip leaves a gap between months and outlines days without data", () => {
  const layout = layOutStrip(
    ["2026-01", "2026-02"],
    new Map(),
    "2026-01-10",
    "2026-02-20",
    "monday",
  );
  // 2026-01-01 is a Thursday: row 3 of a Monday-first week.
  expect(layout.cells[0]).toStrictEqual({
    isoDate: "2026-01-01",
    column: 0,
    row: 3,
    day: undefined,
  });
  expect(
    layout.cells.find((cell) => cell.isoDate === "2026-01-10")?.day,
  ).toStrictEqual({ human: 0, humanAi: 0, bot: 0, agent: 0 });
  // February 1st is a Sunday (row 6), in week 4 plus two gap columns: its
  // label moves one column right, above the month's first full week.
  expect(
    layout.cells.find((cell) => cell.isoDate === "2026-02-01"),
  ).toMatchObject({ column: 6, row: 6 });
  expect(layout.monthLabels).toStrictEqual([
    { isoMonth: "2026-01", column: 1 },
    { isoMonth: "2026-02", column: 7 },
  ]);
  expect(layout.cells.at(-1)?.day).toBeUndefined();
});

test("stripsOf lays out the newest strip first", () => {
  const historyDays = { first: "2024-05-01", last: "2026-03-01" };
  const titles = (range: Parameters<typeof stripsOf>[3]) =>
    stripsOf(new Map(), historyDays, "monday", range).map(
      (strip) => strip.title,
    );
  expect(titles("last-12-months")).toStrictEqual(["Apr 2025 — Mar 2026"]);
  expect(titles("this-year")).toStrictEqual(["2026"]);
  expect(titles("all-years")).toStrictEqual(["2026", "2025", "2024"]);
  expect(titles("last-5-years")).toStrictEqual(["2026", "2025", "2024"]);
  expect(titles("year-2025")).toStrictEqual(["2025"]);
});
