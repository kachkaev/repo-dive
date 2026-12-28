import { expect, test } from "@effect/vitest";

import { builtInCollectors } from "./collectors.ts";
import { commitsToCover } from "./commits-to-cover.ts";
import type { CommitMeta } from "./git-history.ts";

const commitOf = (hash: string, date: string): CommitMeta => ({
  hash,
  authorName: "Alice",
  authorEmail: "alice@example.com",
  authorDate: date,
  committerDate: date,
  subject: hash,
});

const collectorOf = (strategy: "log" | "tree") => {
  const collector = builtInCollectors.find(
    (candidate) => candidate.strategy === strategy,
  );
  if (!collector) {
    throw new Error(`No ${strategy} collector`);
  }
  return collector;
};

// Two parallel histories within one month, and a side branch's commit that is
// the newest of all, so pooling the lineages or ignoring them would show.
const commits = [
  commitOf("side", "2024-01-31T00:00:00Z"),
  commitOf("left-3", "2024-01-30T00:00:00Z"),
  commitOf("right-3", "2024-01-29T00:00:00Z"),
  commitOf("left-2", "2024-01-20T00:00:00Z"),
  commitOf("right-2", "2024-01-19T00:00:00Z"),
  commitOf("right-1", "2024-01-02T00:00:00Z"),
  commitOf("left-1", "2024-01-01T00:00:00Z"),
];
const lineages = [
  { shas: new Set(["left-1", "left-2", "left-3"]), endsAtMs: Infinity },
  { shas: new Set(["right-1", "right-2", "right-3"]), endsAtMs: Infinity },
];

test("a tree-state collector is sampled on each lineage separately", () => {
  const shas = commitsToCover({
    collector: collectorOf("tree"),
    lineages,
    commits,
    policy: "monthly",
  });

  // The newest of the month and the oldest commit, for either lineage.
  expect([...shas].toSorted()).toStrictEqual([
    "left-1",
    "left-3",
    "right-1",
    "right-3",
  ]);
});

test("any other collector is sampled on the history as a whole", () => {
  const shas = commitsToCover({
    collector: collectorOf("log"),
    lineages,
    commits,
    policy: "monthly",
  });

  expect([...shas].toSorted()).toStrictEqual(["left-1", "side"]);
});
