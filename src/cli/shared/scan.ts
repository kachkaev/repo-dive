import {
  Clock,
  Console,
  Effect,
  type FileSystem,
  Ref,
  type Scope,
} from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { closeBlobCache } from "./blob-cache.ts";
import { openCatalog } from "./catalog.ts";
import {
  type Collector,
  collectorCacheKey,
  resolveCollectors,
} from "./collectors.ts";
import { loadConfig } from "./config.ts";
import { resolveRepoRoot } from "./git.ts";
import { listCommits, summarizeCommits } from "./git-history.ts";
import { warnAboutIgnoreFiles } from "./ignore-files.ts";
import { listLineages } from "./lineages.ts";
import { parseSamplingPolicy, type SamplingPolicy } from "./sampling.ts";
import { collectBatch } from "./scan/collect-batch.ts";
import { collectCommit } from "./scan/collect-commit.ts";
import { describePlan, planCollection } from "./scan/plan-collection.ts";
import { formatPace, withScanProgress } from "./scan/scan-progress.ts";
import type { ScanContext } from "./scan/shared/scan-context.ts";
import { sumTallies } from "./scan/shared/scan-tally.ts";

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

  const context: ScanContext = {
    catalog,
    cacheKeyOf,
    filePurposes: config.filePurposes,
    force,
  };
  const plans = yield* Effect.forEach(collectors, (collector) =>
    planCollection({
      context,
      collector,
      lineages,
      commits: selected,
      sampleOverride,
    }),
  );
  yield* Console.log(
    `Plan: ${plans.map((plan) => describePlan(plan)).join(", ")}`,
  );

  const processedRef = yield* Ref.make(0);
  const tallies = yield* withScanProgress(
    Ref.get(processedRef).pipe(
      Effect.map(
        (processed) => `Scanned ${processed}/${selected.length} commits`,
      ),
    ),
    (progress) =>
      Effect.gen(function* () {
        // Collectors that can cover many commits per subprocess do so up
        // front, which leaves the rest to go through commit by commit.
        const batches = yield* Effect.forEach(plans, (plan) =>
          progress
            .track(
              `${plan.collector.name} on ${plan.shas.size} commits`,
              collectBatch({ context, plan, progress }),
            )
            .pipe(
              Effect.map((outcome) => ({
                ...outcome,
                collector: plan.collector,
              })),
            ),
        );

        const startedAt = yield* Clock.currentTimeMillis;
        const reportProcessedCommit = Effect.gen(function* () {
          const processed = yield* Ref.updateAndGet(
            processedRef,
            (count) => count + 1,
          );
          if (processed === selected.length) {
            yield* progress.log(
              `Scanned ${processed}/${selected.length} commits.`,
            );
          } else if (processed % 250 === 0) {
            const pace = formatPace({
              processed,
              total: selected.length,
              elapsedMs: (yield* Clock.currentTimeMillis) - startedAt,
            });
            yield* progress.log(
              `Scanned ${processed}/${selected.length} commits (${pace})…`,
            );
          }
        });

        const commitTallies = yield* Effect.forEach(
          selected,
          ({ hash: sha }) =>
            collectCommit({
              context,
              sha,
              collectors: batches
                .filter(({ remaining }) => remaining.has(sha))
                .map(({ collector }) => collector),
              track: progress.track,
            }).pipe(Effect.tap(() => reportProcessedCommit)),
          { concurrency: 4 },
        );
        return [...batches, ...commitTallies];
      }),
  );
  const { run, skipped, failures } = sumTallies(tallies);

  yield* Console.log(
    [
      `Repository: ${repoRoot}`,
      `Commits: ${summary.commitCount} (${summary.authorCount} authors, ${
        summary.firstCommitDate ?? "n/a"
      } — ${summary.lastCommitDate ?? "n/a"})`,
      `Collector runs: ${run} new, ${skipped} already collected` +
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
