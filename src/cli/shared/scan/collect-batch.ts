import { Duration, Effect, type FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { isCollected, writeCollectorOutput } from "../catalog.ts";
import type { CollectionPlan } from "./plan-collection.ts";
import type { ScanProgress } from "./scan-progress.ts";
import type { ScanContext } from "./shared/scan-context.ts";
import type { ScanTally } from "./shared/scan-tally.ts";

type BatchOutcome = ScanTally & {
  /** The commits left for `collectCommit`, which the batch did not cover. */
  readonly remaining: ReadonlySet<string>;
};

/**
 * Covers a plan's commits in one pass, if its collector knows how to. Commits
 * the pass produced nothing for, or all of them when it failed, remain to be
 * collected one by one.
 */
export const collectBatch = Effect.fn("collectBatch")(function* ({
  context,
  plan,
  progress,
}: {
  readonly context: ScanContext;
  readonly plan: CollectionPlan;
  readonly progress: ScanProgress;
}): Effect.fn.Return<
  BatchOutcome,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const { catalog, cacheKeyOf, filePurposes, force } = context;
  const { collector, shas } = plan;
  if (!collector.collectBatch) {
    return { run: 0, skipped: 0, failures: [], remaining: shas };
  }
  const cacheKey = cacheKeyOf(collector);

  const pending = new Set<string>();
  for (const sha of shas) {
    if (
      force ||
      !(yield* isCollected(
        catalog,
        sha,
        collector,
        cacheKey,
        filePurposes.rulesKey,
      ))
    ) {
      pending.add(sha);
    }
  }
  const skipped = shas.size - pending.size;
  if (pending.size === 0) {
    return { run: 0, skipped, failures: [], remaining: pending };
  }

  const failures: string[] = [];
  const [batchDuration, outputs] = yield* collector
    .collectBatch({ repoRoot: catalog.repoRoot, shas: pending })
    .pipe(
      Effect.catch((error) => {
        failures.push(`Batch ${collector.name}: ${error.message}`);
        return Effect.succeed(new Map<string, unknown>());
      }),
      Effect.timed,
    );
  const durationMs = Math.max(
    1,
    Math.round(Duration.toMillis(batchDuration) / Math.max(1, outputs.size)),
  );

  const written = new Set(
    yield* Effect.forEach(
      outputs.entries().toArray(),
      ([sha, output]) =>
        writeCollectorOutput({
          catalog,
          sha,
          collector,
          cacheKey,
          output,
          durationMs,
        }).pipe(Effect.as(sha)),
      { concurrency: 16 },
    ),
  );
  if (written.size > 0) {
    yield* progress.log(
      `Batched ${collector.name}: ${written.size} commits in one pass.`,
    );
  }

  return {
    run: written.size,
    skipped,
    failures,
    remaining: pending.difference(written),
  };
});
