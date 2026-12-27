import { expect, test } from "@effect/vitest";

import { resolveConfig } from "../config.ts";
import { buildDashboardData } from "./build-dashboard-data.ts";
import type { CommitFacts } from "./commit-facts.ts";
import { makeCommitFacts } from "./commit-facts-fixture.ts";

const build = (commits: readonly CommitFacts[], remoteUrl?: string) =>
  buildDashboardData({
    repoRoot: "/checkouts/analyzed",
    config: resolveConfig({}, "/checkouts/analyzed"),
    commits,
    remoteUrl,
    generatedAt: "2026-06-01T00:00:00Z",
  });

test("the date range spans both clocks, whatever their UTC offsets", () => {
  const { repo } = build([
    makeCommitFacts({
      authoredAt: "2026-01-02T00:30:00+02:00",
      committedAt: "2026-03-01T00:00:00Z",
    }),
    makeCommitFacts({
      // Later than the first commit's date, though it sorts before it.
      authoredAt: "2026-01-01T23:00:00Z",
      committedAt: "2026-03-02T00:00:00Z",
    }),
  ]);
  expect(repo.firstCommitDate).toBe("2026-01-02T00:30:00+02:00");
  expect(repo.lastCommitDate).toBe("2026-03-02T00:00:00Z");
});

test("the repo goes by its remote's name, or else its folder's", () => {
  const commits = [makeCommitFacts()];
  expect(build(commits, "https://example.com/org/dive").repo.name).toBe("dive");
  expect(build(commits).repo.name).toBe("analyzed");
});

test("line and file survival each come from their own metric", () => {
  const categories = { cohort: "2026-01" };
  const { survival, fileSurvival } = build([
    makeCommitFacts({
      facts: [
        { metric: "survival.lines", value: 30, categories },
        { metric: "survival.files", value: 2, categories },
      ],
    }),
  ]);
  expect(survival.map((row) => row.byCohort)).toStrictEqual([
    { "2026-01": 30 },
  ]);
  expect(fileSurvival.map((row) => row.byCohort)).toStrictEqual([
    { "2026-01": 2 },
  ]);
});
