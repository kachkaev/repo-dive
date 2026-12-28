import { expect, test } from "@effect/vitest";

import { rangeCaptionOf, summarize } from "./captions.ts";
import { commitOn } from "./commit-fixture.ts";
import { dayTotalsOf } from "./day-totals.ts";
import { stripsOf } from "./strip-layout.ts";

test("the caption counts what the filter draws", () => {
  const commits = [
    commitOn("2026-01-05"),
    commitOn("2026-01-05", "human", true),
    commitOn("2026-01-06", "bot"),
    commitOn("2026-01-06", "bot"),
    commitOn("2026-01-06", "bot"),
  ];
  const strips = stripsOf(
    dayTotalsOf(commits),
    { first: "2026-01-05", last: "2026-01-31" },
    "monday",
    "this-year",
  );
  expect(rangeCaptionOf(strips, "all")).toStrictEqual({
    rangeSummary: "5 commits in this range — 2 human (1 AI-assisted) · 3 bot",
    busiest: {
      isoDate: "2026-01-06",
      day: { human: 0, humanAi: 0, bot: 3, agent: 0 },
    },
  });
  expect(rangeCaptionOf(strips, "human").rangeSummary).toBe(
    "2 human commits in this range — 1 AI-assisted",
  );
  expect(summarize({ human: 0, humanAi: 0, bot: 1, agent: 0 }, "bot")).toBe(
    "1 bot commit",
  );
});
