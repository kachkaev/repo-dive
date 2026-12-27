import path from "node:path";

import { Effect, type FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import {
  type BlobCacheNamespace,
  listBlobCacheNamespaces,
} from "../../shared/blob-cache.ts";
import { readCollectorCacheKey } from "../../shared/catalog.ts";
import {
  builtInCollectors,
  collectorCacheKey,
  describesTreeState,
} from "../../shared/collectors.ts";
import { loadConfig } from "../../shared/config.ts";
import { runGit } from "../../shared/git.ts";
import { listMainlineShas } from "../../shared/lineages.ts";
import { readdirIfExists } from "./readdir-if-exists.ts";

type StaleOutput = {
  readonly sha: string;
  readonly collectorName: string;
  readonly reason: string;
};

type CollectorOutput = {
  readonly sha: string;
  readonly collectorName: string;
};

/** Everything in the catalog that gc could remove; building it removes nothing. */
export type GcPlan = {
  readonly catalogPath: string;
  readonly commitsPath: string;
  /** Catalog commit shas not reachable from HEAD. */
  readonly unreachableShas: readonly string[];
  /** Snapshot outputs stored under commits off HEAD's first-parent chain. */
  readonly offMainlineOutputs: readonly CollectorOutput[];
  /** Outputs whose collector is unknown or whose version is no longer current. */
  readonly staleOutputs: readonly StaleOutput[];
  /** Output counts per collector present in the catalog. */
  readonly countsByCollector: ReadonlyMap<string, number>;
  /** Blob-cache namespaces no registered collector can ever look up again. */
  readonly staleCacheNamespaces: readonly BlobCacheNamespace[];
};

export const buildGcPlan = Effect.fn("buildGcPlan")(function* (
  repoRoot: string,
): Effect.fn.Return<
  GcPlan,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const config = yield* loadConfig(repoRoot);
  const catalogPath = config.catalogPath;
  const commitsPath = path.join(catalogPath, "commits");
  const catalogShas = yield* readdirIfExists(commitsPath);

  const reachable = new Set(
    (yield* runGit(["-C", repoRoot, "rev-list", "HEAD"]))
      .split("\n")
      .filter(Boolean),
  );
  const mainlineShas = yield* listMainlineShas(repoRoot);

  const currentCacheKeys = new Map(
    builtInCollectors.map((collector) => [
      collector.name,
      collectorCacheKey(collector, config),
    ]),
  );
  const snapshotCollectorNames = new Set(
    builtInCollectors
      .filter((collector) => describesTreeState(collector))
      .map((collector) => collector.name),
  );

  const unreachableShas: string[] = [];
  const offMainlineOutputs: CollectorOutput[] = [];
  const staleOutputs: StaleOutput[] = [];
  const countsByCollector = new Map<string, number>();

  for (const sha of catalogShas) {
    if (!reachable.has(sha)) {
      unreachableShas.push(sha);
      continue;
    }

    const collectorNames = yield* readdirIfExists(path.join(commitsPath, sha));
    for (const collectorName of collectorNames) {
      countsByCollector.set(
        collectorName,
        (countsByCollector.get(collectorName) ?? 0) + 1,
      );

      if (!mainlineShas.has(sha) && snapshotCollectorNames.has(collectorName)) {
        offMainlineOutputs.push({ sha, collectorName });
      }

      const currentCacheKey = currentCacheKeys.get(collectorName);
      if (currentCacheKey === undefined) {
        staleOutputs.push({
          sha,
          collectorName,
          reason: "collector no longer exists",
        });
        continue;
      }
      const writtenCacheKey = yield* readCollectorCacheKey(
        { repoRoot, rootPath: catalogPath },
        sha,
        collectorName,
      );
      if (writtenCacheKey !== currentCacheKey) {
        staleOutputs.push({
          sha,
          collectorName,
          reason: `fingerprint ${String(writtenCacheKey)} ≠ current ${currentCacheKey}`,
        });
      }
    }
  }

  // A cache namespace is live only while some registered collector still
  // computes the very fingerprint it was written under; anything else is
  // unreachable by construction, since lookups key on exactly that pair.
  const liveNamespaces = new Set(
    [...currentCacheKeys].map(
      ([collectorName, cacheKey]) => `${collectorName}:${cacheKey}`,
    ),
  );
  const staleCacheNamespaces = (yield* Effect.try(() =>
    listBlobCacheNamespaces(catalogPath),
  )).filter(
    (namespace) =>
      !liveNamespaces.has(`${namespace.collector}:${namespace.cacheKey}`),
  );

  return {
    catalogPath,
    commitsPath,
    unreachableShas,
    offMainlineOutputs,
    staleOutputs,
    countsByCollector,
    staleCacheNamespaces,
  };
});

export const staleCacheEntryCount = (plan: GcPlan): number =>
  plan.staleCacheNamespaces.reduce(
    (total, namespace) => total + namespace.entryCount,
    0,
  );
