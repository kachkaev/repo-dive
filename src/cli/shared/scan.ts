import { createHash } from "node:crypto";

import {
  Clock,
  Console,
  Duration,
  Effect,
  type FileSystem,
  Ref,
  Schema,
  type Scope,
} from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { closeBlobCache } from "./blob-cache.ts";
import {
  type Catalog,
  confirmSourceRules,
  isCollected,
  openCatalog,
  readSourceFilesPathsKey,
  type SourceFilesStamp,
  writeCollectorOutput,
} from "./catalog.ts";
import { causeMessage } from "./cause-message.ts";
import {
  type Collector,
  collectorCacheKey,
  resolveCollectors,
} from "./collectors.ts";
import { commitsToCover } from "./commits-to-cover.ts";
import { loadConfig } from "./config.ts";
import type { FilePurposes } from "./file-purposes.ts";
import { listTreeBlobs, resolveRepoRoot, type TreeBlob } from "./git.ts";
import { listCommits, summarizeCommits } from "./git-history.ts";
import { warnAboutIgnoreFiles } from "./ignore-files.ts";
import { listLineages } from "./lineages.ts";
import {
  parseSamplingPolicy,
  samplingLabel,
  type SamplingPolicy,
} from "./sampling.ts";
import { type ScanProgress, withScanProgress } from "./scan/scan-progress.ts";
import { withTemporaryWorktree } from "./scan/with-temporary-worktree.ts";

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

/**
 * A scan's remaining time at the precision an estimate deserves: seconds only
 * while under a minute, whole minutes from then on (`~1m`, not `~1m 52s`).
 */
export const formatTimeLeft = (seconds: number): string =>
  seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m`;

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

type CommitOutcome = {
  readonly run: number;
  readonly skipped: number;
  /** Failed runs are recorded here instead of aborting the whole scan. */
  readonly failures: readonly string[];
};

const collectCommit = Effect.fn("collectCommit")(function* ({
  catalog,
  sha,
  collectors,
  cacheKeyOf,
  filePurposes,
  force,
  track,
}: {
  readonly catalog: Catalog;
  readonly sha: string;
  readonly collectors: readonly Collector[];
  readonly cacheKeyOf: (collector: Collector) => string;
  readonly filePurposes: FilePurposes;
  readonly force: boolean;
  readonly track: ScanProgress["track"];
}): Effect.fn.Return<
  CommitOutcome,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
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

  const direct = pending.filter(
    (collector) => collector.strategy !== "worktree",
  );
  const needingWorktree = pending.filter(
    (collector) => collector.strategy === "worktree",
  );
  const labelOf = (collector: Collector): string =>
    `${collector.name} on ${sha.slice(0, 10)}`;

  let run = 0;
  for (const collector of direct) {
    const failure = yield* track(
      labelOf(collector),
      runCollector({
        catalog,
        sha,
        collector,
        cacheKey: cacheKeyOf(collector),
        filePurposes,
        sourceFiles,
        listTree,
      }),
    ).pipe(
      Effect.as(undefined),
      Effect.catch((error) => Effect.succeed(error.message)),
    );
    if (failure === undefined) {
      run += 1;
    } else {
      failures.push(failure);
    }
  }

  if (needingWorktree.length > 0) {
    const worktreeFailures = yield* withTemporaryWorktree(
      catalog.repoRoot,
      sha,
      (worktreePath) =>
        Effect.forEach(needingWorktree, (collector) =>
          track(
            labelOf(collector),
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
          ),
        ),
    ).pipe(
      Effect.catch((error) =>
        Effect.succeed([`Worktree for ${sha.slice(0, 10)}: ${error.message}`]),
      ),
    );
    for (const failure of worktreeFailures) {
      if (failure === undefined) {
        run += 1;
      } else {
        failures.push(failure);
      }
    }
  }

  return { run, skipped, failures };
});

export const runScan = Effect.fn("runScan")(function* ({
  repoPath,
  collectorNames,
  maxCommits,
  sample,
  force = false,
}: {
  readonly repoPath: string;
  readonly collectorNames?: string | undefined;
  readonly maxCommits?: number | undefined;
  readonly sample?: string | undefined;
  readonly force?: boolean | undefined;
}): Effect.fn.Return<
  void,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | Scope.Scope | FileSystem.FileSystem
> {
  const collectors = yield* Effect.fromResult(
    resolveCollectors(collectorNames),
  );

  let sampleOverride: SamplingPolicy | undefined;
  if (sample !== undefined) {
    sampleOverride = yield* Effect.fromResult(parseSamplingPolicy(sample));
  }

  const repoRoot = yield* resolveRepoRoot(repoPath);
  const commits = yield* listCommits(repoRoot);
  const selected =
    maxCommits === undefined ? commits : commits.slice(0, maxCommits);

  // Loaded before the catalog is opened: the config decides where it lives.
  // One fingerprint per collector for the whole run follows from it too — the
  // config is fixed, so it decides re-collection uniformly across commits.
  const config = yield* loadConfig(repoRoot);
  const catalog = yield* openCatalog({
    repoRoot,
    catalogPath: config.catalogPath,
  });
  // Collectors open the blob cache as they go. Closing it when the scan ends,
  // however it ends, keeps SQLite's write-ahead log from staying on disk.
  yield* Effect.addFinalizer(() =>
    Effect.try(() => {
      closeBlobCache(catalog.rootPath);
    }).pipe(Effect.ignore),
  );
  const summary = summarizeCommits(commits);

  const cacheKeys = new Map(
    collectors.map((collector) => [
      collector.name,
      collectorCacheKey(collector, config),
    ]),
  );
  const cacheKeyOf = (collector: Collector): string =>
    cacheKeys.get(collector.name) ?? collectorCacheKey(collector, config);

  const lineages = yield* listLineages(repoRoot);

  const plans = yield* Effect.forEach(collectors, (collector) =>
    Effect.gen(function* () {
      const policy = sampleOverride ?? collector.defaultSampling;
      const cover = (coverPolicy: SamplingPolicy) =>
        commitsToCover({
          collector,
          lineages,
          commits: selected,
          policy: coverPolicy,
        });
      const planned = cover(policy);
      if (
        force ||
        sampleOverride !== undefined ||
        policy === "all" ||
        !collector.scansSourceFiles
      ) {
        return { collector, policy, planned, shas: planned };
      }
      // Sampling moves on as the history grows, yet `index` reads every output
      // there is: the mid-month HEAD of an earlier scan, say. Once the file
      // purpose rules change, those would keep answering for the old rules, so
      // they get checked as well. A scan asked to do something narrower leaves
      // them for the next plain one.
      const cacheKey = cacheKeyOf(collector);
      const rulesKey = config.filePurposes.rulesKey;
      const outdated = yield* Effect.forEach(
        [...cover("all")].filter((sha) => !planned.has(sha)),
        (sha) =>
          Effect.all({
            current: isCollected(catalog, sha, collector, cacheKey, rulesKey),
            pathsKey: readSourceFilesPathsKey(
              catalog,
              sha,
              collector,
              cacheKey,
            ),
          }).pipe(
            Effect.map(({ current, pathsKey }) =>
              !current && pathsKey !== undefined ? [sha] : [],
            ),
          ),
        { concurrency: 16 },
      );
      return {
        collector,
        policy,
        planned,
        shas: new Set([...planned, ...outdated.flat()]),
      };
    }),
  );

  yield* Console.log(
    `Plan: ${plans
      .map(
        (plan) =>
          `${plan.collector.name} → ${plan.planned.size} commits (${samplingLabel(plan.policy)})` +
          (plan.shas.size > plan.planned.size
            ? ` + ${plan.shas.size - plan.planned.size} earlier samples to check against edited file purpose rules`
            : ""),
      )
      .join(", ")}`,
  );

  let totalRun = 0;
  let totalSkipped = 0;
  const failures: string[] = [];

  // Batch phase: collectors that can cover many commits per subprocess do so
  // up front; whatever they produced is excluded from the per-commit phase.
  const batchDone = new Map<string, ReadonlySet<string>>();
  const processedRef = yield* Ref.make(0);
  const outcomes = yield* withScanProgress(
    Ref.get(processedRef).pipe(
      Effect.map(
        (processed) => `Scanned ${processed}/${selected.length} commits`,
      ),
    ),
    (progress) =>
      Effect.gen(function* () {
        for (const plan of plans) {
          const { collector } = plan;
          const { collectBatch } = collector;
          if (!collectBatch) {
            continue;
          }
          yield* progress.track(
            `${collector.name} on ${plan.shas.size} commits`,
            Effect.gen(function* () {
              const pending = new Set<string>();
              for (const sha of plan.shas) {
                if (
                  force ||
                  !(yield* isCollected(
                    catalog,
                    sha,
                    collector,
                    cacheKeyOf(collector),
                    config.filePurposes.rulesKey,
                  ))
                ) {
                  pending.add(sha);
                }
              }
              totalSkipped += plan.shas.size - pending.size;
              if (pending.size === 0) {
                batchDone.set(collector.name, plan.shas);
                return;
              }

              const [batchDuration, outputs] = yield* collectBatch({
                repoRoot,
                shas: pending,
              }).pipe(
                Effect.catch((error) => {
                  failures.push(`Batch ${collector.name}: ${error.message}`);
                  return Effect.succeed(new Map<string, unknown>());
                }),
                Effect.timed,
              );
              const durationMs = Math.max(
                1,
                Math.round(
                  Duration.toMillis(batchDuration) / Math.max(1, outputs.size),
                ),
              );

              const written = new Set(
                yield* Effect.forEach(
                  outputs.entries().toArray(),
                  ([sha, output]) =>
                    writeCollectorOutput({
                      catalog,
                      sha,
                      collector,
                      cacheKey: cacheKeyOf(collector),
                      output,
                      durationMs,
                    }).pipe(Effect.as(sha)),
                  { concurrency: 16 },
                ),
              );
              totalRun += written.size;

              const done = new Set(plan.shas);
              for (const sha of pending) {
                if (!written.has(sha)) {
                  done.delete(sha); // fall back to per-commit collect()
                }
              }
              batchDone.set(collector.name, done);
              if (written.size > 0) {
                yield* progress.log(
                  `Batched ${collector.name}: ${written.size} commits in one pass.`,
                );
              }
            }),
          );
        }

        const startedAt = yield* Clock.currentTimeMillis;

        const formatEta = (processed: number, now: number): string => {
          const elapsedSeconds = (now - startedAt) / 1000;
          const rate = processed / Math.max(1, elapsedSeconds);
          const remainingSeconds = Math.round(
            (selected.length - processed) / Math.max(0.01, rate),
          );
          return `${Math.round(rate)}/s, ~${formatTimeLeft(remainingSeconds)} left`;
        };

        return yield* Effect.forEach(
          selected,
          (commit) =>
            collectCommit({
              catalog,
              sha: commit.hash,
              collectors: plans
                .filter(
                  (plan) =>
                    plan.shas.has(commit.hash) &&
                    !batchDone.get(plan.collector.name)?.has(commit.hash),
                )
                .map((plan) => plan.collector),
              cacheKeyOf,
              filePurposes: config.filePurposes,
              force,
              track: progress.track,
            }).pipe(
              Effect.tap(() =>
                Effect.gen(function* () {
                  const processed = yield* Ref.updateAndGet(
                    processedRef,
                    (count) => count + 1,
                  );
                  if (processed === selected.length) {
                    yield* progress.log(
                      `Scanned ${processed}/${selected.length} commits.`,
                    );
                  } else if (processed % 250 === 0) {
                    const now = yield* Clock.currentTimeMillis;
                    yield* progress.log(
                      `Scanned ${processed}/${selected.length} commits (${formatEta(processed, now)})…`,
                    );
                  }
                }),
              ),
            ),
          { concurrency: 4 },
        );
      }),
  );

  for (const outcome of outcomes) {
    totalRun += outcome.run;
    totalSkipped += outcome.skipped;
    failures.push(...outcome.failures);
  }

  yield* Console.log(
    [
      `Repository: ${repoRoot}`,
      `Commits: ${summary.commitCount} (${summary.authorCount} authors, ${
        summary.firstCommitDate ?? "n/a"
      } — ${summary.lastCommitDate ?? "n/a"})`,
      `Collector runs: ${totalRun} new, ${totalSkipped} already collected` +
        (failures.length > 0 ? `, ${failures.length} failed` : ""),
      `Catalog: ${catalog.rootPath}`,
    ].join("\n"),
  );

  if (failures.length > 0) {
    yield* Console.error(
      [
        `${failures.length} collector runs failed (re-run scan to retry):`,
        ...failures.slice(0, 10).map((message) => `  ${message}`),
        ...(failures.length > 10
          ? [`  … and ${failures.length - 10} more`]
          : []),
      ].join("\n"),
    );
  }

  yield* warnAboutIgnoreFiles({ repoRoot, config });
}, Effect.scoped);
