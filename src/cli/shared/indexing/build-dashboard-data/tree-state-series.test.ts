import { describe, expect, test } from "@effect/vitest";

import { makeCommitFacts } from "../commit-facts-fixture.ts";
import {
  buildDependenciesSeries,
  buildDirectivesSeries,
  buildFileTypesSeries,
  buildTopRules,
} from "./tree-state-series.ts";

const filesOf = (extension: string, value: number) => ({
  metric: "files.count",
  value,
  categories: { extension },
});

describe("buildFileTypesSeries", () => {
  // Extensions nobody has a language for keep their own label, so each of
  // these is a language of its own.
  const extensions = Array.from({ length: 17 }, (_, index) => `.x${index}y`);

  test("folds all but the newest sample's 15 biggest languages into Other", () => {
    const rows = buildFileTypesSeries([
      // The fold follows the newest sample, however big a language once was.
      makeCommitFacts({
        facts: extensions.map((extension, index) => filesOf(extension, index)),
      }),
      makeCommitFacts({
        facts: extensions.map((extension, index) =>
          filesOf(extension, 100 - index),
        ),
      }),
    ]);
    const [older, newest] = rows.map(({ byLanguage }) => byLanguage);
    expect(Object.keys(newest ?? {})).toHaveLength(16);
    expect(newest?.["Other"]).toBe(100 - 15 + (100 - 16));
    expect(older?.["Other"]).toBe(15 + 16);
    expect(Object.keys(older ?? {})).toStrictEqual(Object.keys(newest ?? {}));
    expect(
      rows.map(({ totalFiles }) => totalFiles),
      "the totals still count every file",
    ).toStrictEqual([136, 1564]);
  });

  test("has no Other when every language is named", () => {
    const [row] = buildFileTypesSeries([
      makeCommitFacts({
        facts: [filesOf(".ts", 2), filesOf(".mts", 1), filesOf(".md", 1)],
      }),
    ]);
    expect(row?.byLanguage).toStrictEqual({ TypeScript: 3, Markdown: 1 });
  });
});

test("a scanned commit without dependencies is a zero, not a gap", () => {
  const scanned = makeCommitFacts({
    facts: [{ metric: "dependencies.scanned", value: 1 }],
  });
  expect(buildDependenciesSeries([makeCommitFacts(), scanned])).toStrictEqual([
    {
      sha: scanned.sha.slice(0, 10),
      date: scanned.committedAt,
      resolved: 0,
      manifestCount: 0,
      directProd: 0,
      directDev: 0,
      directOptional: 0,
      byPackageManager: {},
    },
  ]);
});

const disabled = (
  rule: string,
  linter: string,
  value: number,
  type = "line",
) => ({
  metric: "directives.lint",
  value,
  categories: { rule, linter, type },
});

const tsDirectives = (type: string, value: number) => ({
  metric: "directives.ts",
  value,
  categories: { type },
});

test("top rules rank by both linters' suppressions at the newest commit that has any", () => {
  expect(
    buildTopRules([
      makeCommitFacts({ facts: [disabled("old-rule", "eslint", 9)] }),
      makeCommitFacts({
        facts: [
          disabled("no-console", "eslint", 3),
          disabled("no-alert", "eslint", 2),
          disabled("no-alert", "oxlint", 2),
          disabled("no-eval", "oxlint", 0),
        ],
      }),
      makeCommitFacts(),
    ]),
  ).toStrictEqual([
    { rule: "no-alert", count: 4, byLinter: { eslint: 2, oxlint: 2 } },
    { rule: "no-console", count: 3, byLinter: { eslint: 3 } },
  ]);
});

test("directives keep linters and kinds of comment apart", () => {
  const commit = makeCommitFacts({
    facts: [
      disabled("no-console", "eslint", 1, "next-line"),
      disabled("no-console", "eslint", 2, "line"),
      disabled("no-console", "eslint", 3, "block"),
      disabled("no-console", "oxlint", 4, "next-line"),
      disabled("no-console", "oxlint", 5, "line"),
      disabled("no-console", "oxlint", 6, "block"),
      { metric: "directives.lintBlockCoveredLines", value: 7 },
      tsDirectives("ignore", 8),
      tsDirectives("expectError", 9),
      tsDirectives("nocheck", 10),
      { metric: "todos.count", value: 11 },
    ],
  });
  expect(buildDirectivesSeries([commit])).toStrictEqual([
    {
      sha: commit.sha.slice(0, 10),
      date: commit.committedAt,
      eslintNextLine: 1,
      eslintLine: 2,
      eslintBlocks: 3,
      oxlintNextLine: 4,
      oxlintLine: 5,
      oxlintBlocks: 6,
      blockCoveredLines: 7,
      tsIgnore: 8,
      tsExpectError: 9,
      tsNocheck: 10,
      todos: 11,
    },
  ]);
});
