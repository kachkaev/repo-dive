import { expect, test } from "@effect/vitest";

import { makeCommitFacts } from "../commit-facts-fixture.ts";
import { buildSurvivalSeries } from "./survival-series.ts";

const labelOf = (email: string): string =>
  email.endsWith("@bots.example") ? "Bots" : email;

const survivingLines = (
  value: number,
  categories: Readonly<Record<string, string>>,
) => ({ metric: "survival.lines", value, categories });

test("groups living units by label, language, purpose and authored year", () => {
  const commit = makeCommitFacts({
    authoredAt: "2026-01-01T00:00:00Z",
    committedAt: "2026-02-01T00:00:00Z",
    facts: [
      survivingLines(1, {
        author: "one@bots.example",
        cohort: "2024-05",
        extension: ".ts",
        purpose: "Code",
      }),
      survivingLines(2, {
        author: "two@bots.example",
        cohort: "2024-11",
        extension: ".mts",
        purpose: "Tests",
      }),
      survivingLines(4, {
        author: "alice@example.com",
        cohort: "2025-01",
        extension: ".ts",
        purpose: "Code",
      }),
      { metric: "survival.files", value: 100 },
    ],
  });
  expect(
    buildSurvivalSeries([commit], "survival.lines", labelOf),
  ).toStrictEqual([
    {
      sha: commit.sha.slice(0, 10),
      date: "2026-02-01T00:00:00Z",
      byCohort: { "2024-05": 1, "2024-11": 2, "2025-01": 4 },
      byContributor: { Bots: 3, "alice@example.com": 4 },
      byContributorYear: {
        Bots: { "2024": 3 },
        "alice@example.com": { "2025": 4 },
      },
      byLanguage: { TypeScript: 7 },
      byLanguageYear: { TypeScript: { "2024": 3, "2025": 4 } },
      byPurpose: { Code: 5, Tests: 2 },
      byPurposeYear: {
        Code: { "2024": 1, "2025": 4 },
        Tests: { "2024": 2 },
      },
    },
  ]);
});

test("leaves out commits without the metric and commits off the lineages", () => {
  const facts = [survivingLines(1, { cohort: "2025-01" })];
  const onLineage = makeCommitFacts({ facts });
  expect(
    buildSurvivalSeries(
      [
        makeCommitFacts(),
        onLineage,
        makeCommitFacts({ facts, lineage: undefined }),
      ],
      "survival.lines",
      labelOf,
    ).map(({ sha }) => sha),
  ).toStrictEqual([onLineage.sha.slice(0, 10)]);
});

/**
 * Builds a series from samples of 1, 2, 4, … lines, and returns the sizes of
 * those kept. `renewed` says which were collected since outputs kept paths,
 * and so have a purpose.
 */
const sizesKept = (renewed: readonly boolean[]): number[] =>
  buildSurvivalSeries(
    renewed.map((isRenewed, index) =>
      makeCommitFacts({
        facts: [
          survivingLines(2 ** index, {
            cohort: "all",
            ...(isRenewed && { purpose: "Code" }),
          }),
        ],
      }),
    ),
    "survival.lines",
    labelOf,
  ).map(({ byCohort }) => byCohort["all"] ?? 0);

test("outdated samples older than every renewed one are kept", () => {
  expect(sizesKept([false, false, true, true])).toStrictEqual([1, 2, 4, 8]);
});

test("outdated samples among the renewed ones are dropped", () => {
  expect(sizesKept([false, true, false, true, false])).toStrictEqual([1, 2, 8]);
});

test("nothing is dropped before any sample is renewed", () => {
  expect(sizesKept([false, false])).toStrictEqual([1, 2]);
});
