import { expect, test } from "@effect/vitest";

import { commitOn } from "./commit-fixture.ts";
import { dayTotalsOf } from "./day-totals.ts";

test("dayTotalsOf buckets commits by the author's own date and kind", () => {
  const totals = dayTotalsOf([
    commitOn("2026-01-05"),
    commitOn("2026-01-05", "human", true),
    commitOn("2026-01-05", "bot"),
    commitOn("2026-01-06", "ai"),
    // Written before per-commit kinds: counted as human.
    { date: "2026-01-06T23:30:00-05:00", ai: false },
  ]);
  expect(Object.fromEntries(totals)).toStrictEqual({
    "2026-01-05": { human: 2, humanAi: 1, bot: 1, agent: 0 },
    "2026-01-06": { human: 1, humanAi: 0, bot: 0, agent: 1 },
  });
});
