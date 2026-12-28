import { createHash } from "node:crypto";

import { Duration, Effect, type FileSystem, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import {
  type Catalog,
  confirmSourceRules,
  isCollected,
  readSourceFilesPathsKey,
  type SourceFilesStamp,
  writeCollectorOutput,
} from "../catalog.ts";
import { causeMessage } from "../cause-message.ts";
import type { Collector } from "../collectors.ts";
import type { FilePurposes } from "../file-purposes.ts";
import { listTreeBlobs, type TreeBlob } from "../git.ts";
import type { ScanProgress } from "./scan-progress.ts";
import type { ScanContext } from "./shared/scan-context.ts";
import type { ScanTally } from "./shared/scan-tally.ts";
import { withTemporaryWorktree } from "./with-temporary-worktree.ts";

class CollectorRunError extends Schema.TaggedError<CollectorRunError>()(
  "CollectorRunError",
  {
    collectorName: Schema.String,
    sha: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Collector ${this.collectorName} failed on ${this.sha.slice(0, 10)}: ${causeMessage(this.cause)}`;
  }
}

type ListTree = () => Effect.Effect<
  readonly TreeBlob[],
  Error,
  ChildProcessSpawner.ChildProcessSpawner
>;

/** Hashes a commit's source files, in the order of its tree listing. */
const sourceFilesPathsKey = (
  listTree: ListTree,
  filePurposes: FilePurposes,
): Effect.Effect<string, Error, ChildProcessSpawner.ChildProcessSpawner> =>
  listTree().pipe(
    Effect.map((blobs) => {
      const hash = createHash("sha256");
      for (const { filePath } of blobs) {
        if (filePurposes.classify(filePath).source) {
          hash.update(filePath).update("\0");
        }
      }
      return hash.digest("hex").slice(0, 12);
    }),
  );

const runCollector = ({
  catalog,
  sha,
  collector,
  cacheKey,
  filePurposes,
  sourceFiles,
  listTree,
  worktreePath,
}: {
  readonly catalog: Catalog;
  readonly sha: string;
  readonly collector: Collector;
  readonly cacheKey: string;
  readonly filePurposes: FilePurposes;
  readonly sourceFiles: SourceFilesStamp | undefined;
  readonly listTree: ListTree;
  readonly worktreePath?: string | undefined;
}): Effect.Effect<
  void,
  CollectorRunError | Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> =>
  collector
    .collect({
      repoRoot: catalog.repoRoot,
      catalogPath: catalog.rootPath,
      sha,
      cacheKey,
      isSourceFile: (filePath) => filePurposes.classify(filePath).source,
      listTree,
      worktreePath,
    })
    .pipe(
      Effect.mapError(
        (cause) =>
          new CollectorRunError({ collectorName: collector.name, sha, cause }),
      ),
      Effect.timed,
      Effect.flatMap(([duration, output]) =>
        writeCollectorOutput({
          catalog,
          sha,
          collector,
          cacheKey,
          sourceFiles: collector.scansSourceFiles ? sourceFiles : undefined,
          output,
          durationMs: Math.round(Duration.toMillis(duration)),
        }),
      ),
    );

/**
 * Runs the given collectors on one commit, except where the catalog already
 * holds an output that is still valid.
 */
export const collectCommit = Effect.fn("collectCommit")(function* ({
  context,
  sha,
  collectors,
  track,
}: {
  readonly context: ScanContext;
  readonly sha: string;
  readonly collectors: readonly Collector[];
  readonly track: ScanProgress["track"];
}): Effect.fn.Return<
  ScanTally,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const { catalog, cacheKeyOf, filePurposes, force } = context;
  const pending: Collector[] = [];
  let skipped = 0;
  const rulesKey = filePurposes.rulesKey;

  const failures: string[] = [];

  // Listed at most once per commit, and only when something is left to do: an
  // up-to-date catalog stays a matter of reading sidecars.
  const cachedTree = yield* Effect.cached(listTreeBlobs(catalog.repoRoot, sha));
  const listTree: ListTree = () => cachedTree;
  let sourceFiles: SourceFilesStamp | undefined;

  for (const collector of collectors) {
    const cacheKey = cacheKeyOf(collector);
    if (
      !force &&
      (yield* isCollected(catalog, sha, collector, cacheKey, rulesKey))
    ) {
      skipped += 1;
      continue;
    }
    if (collector.scansSourceFiles) {
      if (sourceFiles === undefined) {
        const pathsKey = yield* sourceFilesPathsKey(
          listTree,
          filePurposes,
        ).pipe(
          Effect.catch((error) => {
            failures.push(`Tree of ${sha.slice(0, 10)}: ${error.message}`);
            return Effect.succeed(undefined);
          }),
        );
        if (pathsKey === undefined) {
          continue;
        }
        sourceFiles = { rulesKey, pathsKey };
      }
      // New rules that pick the very same source files leave the output valid.
      if (
        !force &&
        (yield* readSourceFilesPathsKey(catalog, sha, collector, cacheKey)) ===
          sourceFiles.pathsKey
      ) {
        yield* confirmSourceRules(catalog, sha, collector, sourceFiles);
        skipped += 1;
        continue;
      }
    }
    pending.push(collector);
  }

  /** Runs one collector, answering with what went wrong, if anything did. */
  const attempt = (
    collector: Collector,
    worktreePath?: string,
  ): Effect.Effect<
    string | undefined,
    never,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
  > =>
    track(
      `${collector.name} on ${sha.slice(0, 10)}`,
      runCollector({
        catalog,
        sha,
        collector,
        cacheKey: cacheKeyOf(collector),
        filePurposes,
        sourceFiles,
        listTree,
        worktreePath,
      }),
    ).pipe(
      Effect.as(undefined),
      Effect.catch((error) => Effect.succeed(error.message)),
    );

  const outcomes = yield* Effect.forEach(
    pending.filter((collector) => collector.strategy !== "worktree"),
    (collector) => attempt(collector),
  );

  const needingWorktree = pending.filter(
    (collector) => collector.strategy === "worktree",
  );
  if (needingWorktree.length > 0) {
    outcomes.push(
      ...(yield* withTemporaryWorktree(catalog.repoRoot, sha, (worktreePath) =>
        Effect.forEach(needingWorktree, (collector) =>
          attempt(collector, worktreePath),
        ),
      ).pipe(
        Effect.catch((error) =>
          Effect.succeed([
            `Worktree for ${sha.slice(0, 10)}: ${error.message}`,
          ]),
        ),
      )),
    );
  }

  return {
    run: outcomes.filter((failure) => failure === undefined).length,
    skipped,
    failures: [
      ...failures,
      ...outcomes.filter((failure) => failure !== undefined),
    ],
  };
});
