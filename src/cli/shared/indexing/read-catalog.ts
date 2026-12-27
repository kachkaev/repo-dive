import path from "node:path";

import { Effect, FileSystem, Schema } from "effect";

import {
  builtInCollectors,
  describesTreeState,
  type Fact,
} from "../collectors.ts";
import type { ResolvedConfig } from "../config.ts";
import type { listCommits } from "../git-history.ts";
import type { Lineage } from "../lineages.ts";
import { parseJsonOrUndefined } from "../parse-json-or-undefined.ts";
import type { CommitFacts } from "./commit-facts.ts";

class NoCollectedCommitsError extends Schema.TaggedError<NoCollectedCommitsError>()(
  "NoCollectedCommitsError",
  {
    commitsPath: Schema.String,
  },
) {
  override get message(): string {
    return `No collected commits found in ${this.commitsPath} — run \`repo-dive scan\` first.`;
  }
}

/** How many of the catalog's outputs were left out of the facts, and why. */
export type SkippedOutputs = {
  readonly unknownCollectorDirs: number;
  readonly offMainlineSnapshots: number;
  readonly incompleteOutputs: number;
};

type GitCommit = Effect.Success<ReturnType<typeof listCommits>>[number];

const collectorByName = new Map(
  builtInCollectors.map((collector) => [collector.name, collector]),
);

/** Reads and normalizes every collector's output for one commit. */
const readCommit = Effect.fnUntraced(function* (
  commitDir: string,
  commit: GitCommit,
  lineage: CommitFacts["lineage"],
  classifyFile: ResolvedConfig["filePurposes"]["classify"],
) {
  const fs = yield* FileSystem.FileSystem;
  const factsByCollector = new Map<string, readonly Fact[]>();
  let unknownCollectorDirs = 0;
  let offMainlineSnapshots = 0;
  let incompleteOutputs = 0;
  for (const collectorName of yield* fs.readDirectory(commitDir)) {
    const collector = collectorByName.get(collectorName);
    if (!collector) {
      unknownCollectorDirs += 1;
      continue;
    }
    // Snapshots taken off the mainline (by an older version of this
    // tool, or before a rebase moved the commit aside) would show up
    // as cliffs in every timeline. Leave them in the catalog but out
    // of the cube.
    if (lineage === undefined && describesTreeState(collector)) {
      offMainlineSnapshots += 1;
      continue;
    }
    const text = yield* fs
      .readFileString(path.join(commitDir, collectorName, "output.json"))
      .pipe(
        Effect.catchReason("PlatformError", "NotFound", () => Effect.undefined),
      );
    const raw = text === undefined ? undefined : parseJsonOrUndefined(text);
    // A scan cut short can leave a collector folder without its output,
    // and catalogs from before writes became atomic can hold a
    // truncated one. Neither should cost the rest of the cube.
    if (raw === undefined) {
      incompleteOutputs += 1;
      continue;
    }
    const facts = yield* Effect.try(() =>
      collector.normalize(raw, { classifyFile }),
    );
    factsByCollector.set(collectorName, facts);
  }
  const facts: CommitFacts = {
    sha: commit.hash,
    authoredAt: commit.authorDate,
    committedAt: commit.committerDate,
    authorEmail: commit.authorEmail,
    authorName: commit.authorName,
    lineage,
    factsByCollector,
  };
  return {
    facts,
    skipped: { unknownCollectorDirs, offMainlineSnapshots, incompleteOutputs },
  };
});

const sumSkipped = (counts: readonly SkippedOutputs[]): SkippedOutputs => {
  const sumOf = (key: keyof SkippedOutputs): number =>
    counts.reduce((total, skipped) => total + skipped[key], 0);
  return {
    unknownCollectorDirs: sumOf("unknownCollectorDirs"),
    offMainlineSnapshots: sumOf("offMainlineSnapshots"),
    incompleteOutputs: sumOf("incompleteOutputs"),
  };
};

/**
 * The facts of every commit the catalog has outputs for, oldest first, with
 * identities as they were collected (see `read-mailmap.ts`).
 */
export const readCatalog = Effect.fn("readCatalog")(function* ({
  config,
  gitCommits,
  lineages,
}: {
  readonly config: ResolvedConfig;
  readonly gitCommits: readonly GitCommit[];
  readonly lineages: readonly Lineage[];
}): Effect.fn.Return<
  { commits: CommitFacts[]; skipped: SkippedOutputs },
  Error,
  FileSystem.FileSystem
> {
  const fs = yield* FileSystem.FileSystem;
  const commitsPath = path.join(config.catalogPath, "commits");
  const catalogShas = new Set(
    yield* fs
      .readDirectory(commitsPath)
      .pipe(Effect.orElseSucceed((): string[] => [])),
  );

  // Oldest first so every derived series is naturally chronological, ordered
  // by the very committer date snapshots are plotted against: `git log` order
  // almost always agrees, but a skewed clock can put it out of step, and a
  // timeline whose x coordinate moves backwards draws as a zigzag rather than
  // a curve. Reversed before sorting, so commits sharing a committer date (a
  // rebased batch lands with one) keep git's parent-before-child order.
  const orderedCommits = gitCommits
    .toReversed()
    .filter((commit) => catalogShas.has(commit.hash))
    .toSorted(
      (left, right) =>
        Date.parse(left.committerDate) - Date.parse(right.committerDate),
    );

  if (orderedCommits.length === 0) {
    return yield* new NoCollectedCommitsError({ commitsPath });
  }

  const lineageBySha = new Map<string, CommitFacts["lineage"]>();
  for (const [index, { shas, endsAtMs }] of lineages.entries()) {
    for (const sha of shas) {
      lineageBySha.set(sha, { index, endsAtMs });
    }
  }

  // Concurrent reads still land in input (chronological) order — forEach
  // preserves element order in the collected results.
  const outcomes = yield* Effect.forEach(
    orderedCommits,
    (commit) =>
      readCommit(
        path.join(commitsPath, commit.hash),
        commit,
        lineageBySha.get(commit.hash),
        config.filePurposes.classify,
      ),
    { concurrency: 16 },
  );
  return {
    commits: outcomes.map(({ facts }) => facts),
    skipped: sumSkipped(outcomes.map(({ skipped }) => skipped)),
  };
});
