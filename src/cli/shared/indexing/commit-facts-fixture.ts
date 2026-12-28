import type { Fact } from "../collectors.ts";
import type { CommitFacts } from "./commit-facts.ts";

let commitCount = 0;

/**
 * A commit on the only lineage of a repository, by Alice, landing a day after
 * the previous one made here unless `overrides` say otherwise.
 */
export const makeCommitFacts = ({
  facts = [],
  ...overrides
}: Partial<Omit<CommitFacts, "factsByCollector">> & {
  readonly facts?: readonly Fact[];
} = {}): CommitFacts => {
  // eslint-disable-next-line unicorn/no-top-level-assignment-in-function -- numbers the commits of one test file, so each has a sha and a date of its own
  commitCount += 1;
  const date = new Date(Date.UTC(2026, 0, commitCount)).toISOString();
  return {
    sha: commitCount.toString(16).padStart(40, "0"),
    authoredAt: date,
    committedAt: date,
    authorName: "Alice Example",
    authorEmail: "alice@example.com",
    lineage: { index: 0, endsAtMs: Infinity },
    factsByCollector: new Map([["fixture", facts]]),
    ...overrides,
  };
};
