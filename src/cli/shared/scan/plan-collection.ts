import { Effect, type FileSystem } from "effect";

import { isCollected, readSourceFilesPathsKey } from "../catalog.ts";
import type { Collector } from "../collectors.ts";
import { commitsToCover } from "../commits-to-cover.ts";
import type { CommitMeta } from "../git-history.ts";
import type { Lineage } from "../lineages.ts";
import { samplingLabel, type SamplingPolicy } from "../sampling.ts";
import type { ScanContext } from "./shared/scan-context.ts";

export type CollectionPlan = {
  readonly collector: Collector;
  readonly policy: SamplingPolicy;
  /** The commits the sampling policy picks. */
  readonly planned: ReadonlySet<string>;
  /** `planned`, plus earlier samples to check against edited rules. */
  readonly shas: ReadonlySet<string>;
};

/** Decides which of `commits` (newest first) a scan runs one collector on. */
export const planCollection = Effect.fn("planCollection")(function* ({
  context,
  collector,
  lineages,
  commits,
  sampleOverride,
}: {
  readonly context: ScanContext;
  readonly collector: Collector;
  readonly lineages: readonly Lineage[];
  readonly commits: readonly CommitMeta[];
  /** The policy of `scan --sample`, which replaces every collector's own. */
  readonly sampleOverride: SamplingPolicy | undefined;
}): Effect.fn.Return<CollectionPlan, Error, FileSystem.FileSystem> {
  const { catalog, cacheKeyOf, filePurposes, force } = context;
  const policy = sampleOverride ?? collector.defaultSampling;
  const cover = (coverPolicy: SamplingPolicy) =>
    commitsToCover({
      collector,
      lineages,
      commits,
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
  const rulesKey = filePurposes.rulesKey;
  const outdated = yield* Effect.forEach(
    [...cover("all")].filter((sha) => !planned.has(sha)),
    (sha) =>
      Effect.all({
        current: isCollected(catalog, sha, collector, cacheKey, rulesKey),
        pathsKey: readSourceFilesPathsKey(catalog, sha, collector, cacheKey),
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
});

export const describePlan = (plan: CollectionPlan): string =>
  `${plan.collector.name} → ${plan.planned.size} commits (${samplingLabel(plan.policy)})` +
  (plan.shas.size > plan.planned.size
    ? ` + ${plan.shas.size - plan.planned.size} earlier samples to check against edited file purpose rules`
    : "");
