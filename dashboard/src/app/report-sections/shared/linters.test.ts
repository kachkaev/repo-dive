import { expect, test } from "@effect/vitest";

import { ruleSegmentsOf, shownLintersOf } from "./linters.ts";

test("ruleSegmentsOf splits a rule into its linters' parts in legend order", () => {
  expect(
    ruleSegmentsOf({
      rule: "no-console",
      count: 24,
      byLinter: { oxlint: 23, eslint: 1 },
    }),
  ).toStrictEqual([
    {
      key: "eslint",
      value: 1,
      color: "var(--series-6)",
      title: "1 eslint disables",
    },
    {
      key: "oxlint",
      value: 23,
      color: "var(--series-5)",
      title: "23 oxlint disables",
    },
  ]);
});

test("ruleSegmentsOf leaves a rule without a split in one neutral part", () => {
  expect(ruleSegmentsOf({ rule: "no-console", count: 3 })).toStrictEqual([
    {
      key: "other",
      value: 3,
      color: "var(--text-muted)",
      title: "3 disables",
    },
  ]);
});

test("ruleSegmentsOf credits no known linter with an unknown linter's share", () => {
  expect(
    ruleSegmentsOf({ rule: "no-console", count: 5, byLinter: { eslint: 2 } }),
  ).toStrictEqual([
    {
      key: "eslint",
      value: 2,
      color: "var(--series-6)",
      title: "2 eslint disables",
    },
    {
      key: "other",
      value: 3,
      color: "var(--text-muted)",
      title: "3 other disables",
    },
  ]);
});

test("shownLintersOf lists only the linters some rule was silenced through", () => {
  expect(
    shownLintersOf([
      { rule: "a", count: 2, byLinter: { eslint: 2 } },
      { rule: "b", count: 1 },
    ]),
  ).toStrictEqual(["eslint"]);
  expect(shownLintersOf([{ rule: "b", count: 1 }])).toStrictEqual([]);
});
