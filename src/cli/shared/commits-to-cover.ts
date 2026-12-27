import { type Collector, describesTreeState } from "./collectors.ts";
import type { CommitMeta } from "./git-history.ts";
import type { Lineage } from "./lineages.ts";
import { sampleCommits, type SamplingPolicy } from "./sampling.ts";

/**
 * `policy` applied to each lineage separately, so a monthly policy keeps one
 * snapshot per month of *each* parallel pre-migration history rather than one
 * per month overall.
 */
const sampleTreeCommits = (
  lineages: readonly Lineage[],
  commits: readonly CommitMeta[],
  policy: SamplingPolicy,
): Set<string> => {
  const shas = new Set<string>();
  for (const lineage of lineages) {
    const candidates = commits.filter((commit) =>
      lineage.shas.has(commit.hash),
    );
    for (const commit of sampleCommits(candidates, policy)) {
      shas.add(commit.hash);
    }
  }
  return shas;
};

/**
 * The commits a collector should cover under `policy`. A tree-state collector
 * is sampled per lineage and never runs off them; any other samples the whole
 * list. Shared by `scan` (planning) and `status` (progress targets), which must
 * count the same way, or a collector would stay short of its target however
 * often `scan` is run. `commits` must be ordered newest first.
 */
export const commitsToCover = ({
  collector,
  lineages,
  commits,
  policy,
}: {
  readonly collector: Collector;
  readonly lineages: readonly Lineage[];
  readonly commits: readonly CommitMeta[];
  readonly policy: SamplingPolicy;
}): Set<string> =>
  describesTreeState(collector)
    ? sampleTreeCommits(lineages, commits, policy)
    : new Set(sampleCommits(commits, policy).map((commit) => commit.hash));
