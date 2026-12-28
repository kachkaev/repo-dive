import { expect, test } from "@effect/vitest";

import { commitOn } from "./commit-fixture.ts";
import { dayTotalsOf } from "./day-totals.ts";
import { levelOfFor } from "./intensity-levels.ts";

test("levelOfFor grades counts by the quartiles of the whole history", () => {
  const totals = dayTotalsOf(
    [1, 2, 3, 4, 5, 6, 7, 8].flatMap((count, index) =>
      Array.from({ length: count }, () =>
        commitOn(`2026-03-${String(index + 1).padStart(2, "0")}`),
      ),
    ),
  );
  const levelOf = levelOfFor(totals, "all");
  // Daily counts 1 to 8: the quartile thresholds are 2, 4 and 6.
  expect([0, 1, 2, 3, 4, 5, 6, 7, 8].map(levelOf)).toStrictEqual([
    0, 1, 1, 2, 2, 3, 3, 4, 4,
  ]);
  // Nothing by bots: every day is level 0 under the bot filter.
  expect(levelOfFor(totals, "bot")(0)).toBe(0);
});
