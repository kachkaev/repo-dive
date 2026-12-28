import { expect, test } from "@effect/vitest";

import { calendarOf } from "./calendar-layout.ts";
import { commitOn } from "./commit-fixture.ts";

test("calendarOf returns the same objects for the same inputs", () => {
  const commits = [commitOn("2026-01-05"), commitOn("2026-01-06", "bot")];
  const historyDays = { first: "2026-01-05", last: "2026-01-31" };
  const all = calendarOf(commits, historyDays, "monday", "this-year", "all");
  expect(
    calendarOf(commits, { ...historyDays }, "monday", "this-year", "all"),
  ).toBe(all);
  const bots = calendarOf(commits, historyDays, "monday", "this-year", "bot");
  // A filter changes the levels and the caption, not the strips' layout.
  expect(bots).not.toBe(all);
  expect(bots.strips).toBe(all.strips);
  expect(bots.cellsByIsoDate.get("2026-01-06")?.day?.bot).toBe(1);
});
