import path from "node:path";

import { Console, Effect, FileSystem } from "effect";

import {
  type BlobCacheNamespace,
  pruneBlobCacheNamespaces,
} from "../../shared/blob-cache.ts";
import { type GcPlan, staleCacheEntryCount } from "./gc-plan.ts";
import type { GcSelection } from "./gc-selection.ts";
import { readdirIfExists } from "./readdir-if-exists.ts";

/** What the selections amount to; see {@link applyRemoval} for what else goes. */
type GcRemoval = {
  /**
   * Folders to delete. One can qualify on more than one count (an off-mainline
   * snapshot written by an old version, say), so paths are deduplicated. Some
   * may not exist: a collector is looked for under every commit.
   */
  readonly paths: ReadonlySet<string>;
  readonly cacheNamespaces: readonly BlobCacheNamespace[];
  /** What the paths and namespaces amount to, a phrase per kind of data. */
  readonly descriptions: readonly string[];
};

/** Turns selections into what to delete, without deleting any of it. */
export const resolveRemoval = Effect.fn("resolveRemoval")(function* (
  plan: GcPlan,
  selections: readonly GcSelection[],
): Effect.fn.Return<GcRemoval, Error, FileSystem.FileSystem> {
  const paths = new Set<string>();
  const descriptions: string[] = [];
  let cacheNamespaces: readonly BlobCacheNamespace[] = [];

  for (const selection of selections) {
    switch (selection.kind) {
      case "unreachable": {
        if (plan.unreachableShas.length > 0) {
          for (const sha of plan.unreachableShas) {
            paths.add(path.join(plan.commitsPath, sha));
          }
          descriptions.push(
            `${plan.unreachableShas.length} unreachable commit folders`,
          );
        }
        break;
      }
      case "offMainline": {
        if (plan.offMainlineOutputs.length > 0) {
          for (const { sha, collectorName } of plan.offMainlineOutputs) {
            paths.add(path.join(plan.commitsPath, sha, collectorName));
          }
          descriptions.push(
            `${plan.offMainlineOutputs.length} off-mainline snapshot outputs`,
          );
        }
        break;
      }
      case "stale": {
        if (plan.staleOutputs.length > 0) {
          for (const { sha, collectorName } of plan.staleOutputs) {
            paths.add(path.join(plan.commitsPath, sha, collectorName));
          }
          descriptions.push(
            `${plan.staleOutputs.length} stale collector outputs`,
          );
        }
        if (plan.staleCacheNamespaces.length > 0) {
          cacheNamespaces = plan.staleCacheNamespaces;
          descriptions.push(
            `${staleCacheEntryCount(plan)} stale blob-cache entries`,
          );
        }
        break;
      }
      case "collector": {
        // A name comes straight from a flag and ends up in a path to delete,
        // so only one the plan has seen in the catalog gets any further.
        const count = plan.countsByCollector.get(selection.name) ?? 0;
        if (count === 0) {
          yield* Console.log(
            `Collector "${selection.name}" has no outputs in the catalog.`,
          );
          break;
        }
        for (const sha of yield* readdirIfExists(plan.commitsPath)) {
          paths.add(path.join(plan.commitsPath, sha, selection.name));
        }
        descriptions.push(`${count} outputs of collector "${selection.name}"`);
        break;
      }
    }
  }

  return { paths, cacheNamespaces, descriptions };
});

const removePaths = Effect.fnUntraced(function* (
  paths: Iterable<string>,
): Effect.fn.Return<void, Error, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  yield* Effect.forEach(
    paths,
    (target) => fs.remove(target, { force: true, recursive: true }),
    { concurrency: 8, discard: true },
  );
});

/** Removes commit dirs that became empty after collector-output removal. */
const pruneEmptyCommitDirs = Effect.fn("pruneEmptyCommitDirs")(function* (
  commitsPath: string,
): Effect.fn.Return<number, Error, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  let pruned = 0;
  for (const sha of yield* readdirIfExists(commitsPath)) {
    const commitDir = path.join(commitsPath, sha);
    if ((yield* readdirIfExists(commitDir)).length === 0) {
      yield* fs.remove(commitDir, { force: true, recursive: true });
      pruned += 1;
    }
  }
  return pruned;
});

/**
 * Deletes for real, along with any commit folder that is empty afterwards. Dry
 * runs and unconfirmed removals must not get here.
 */
export const applyRemoval = Effect.fn("applyRemoval")(function* (
  plan: GcPlan,
  { paths, cacheNamespaces }: GcRemoval,
): Effect.fn.Return<
  {
    readonly prunedCommitDirs: number;
    readonly cacheBytesReclaimed: number;
  },
  Error,
  FileSystem.FileSystem
> {
  yield* removePaths(paths);
  const prunedCommitDirs = yield* pruneEmptyCommitDirs(plan.commitsPath);
  const cacheBytesReclaimed =
    cacheNamespaces.length > 0
      ? yield* Effect.try(() =>
          pruneBlobCacheNamespaces(plan.catalogPath, cacheNamespaces),
        )
      : 0;
  return { prunedCommitDirs, cacheBytesReclaimed };
});
