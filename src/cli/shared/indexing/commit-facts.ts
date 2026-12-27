import type { Fact } from "../collectors.ts";

/**
 * Which lineage a commit belongs to and when that lineage's contribution ends,
 * as epoch ms. Tree-state series are composed as the sum of parallel lineages
 * — see `build-dashboard-data/compose-lineage-series.ts`.
 */
type CommitLineage = {
  /** Position in the list of lineages. */
  readonly index: number;
  readonly endsAtMs: number;
};

/**
 * Which of a commit's two dates a series uses comes down to the series' shape,
 * not its subject matter — see docs/specs/04-collectors.md.
 *
 * A **state sample** ("at time T the tree held V lines") is positioned by the
 * instant the measurement was valid, so it takes {@link CommitFacts.committedAt}.
 * A **histogram** ("how many commits fell in this day") bins objects by one of
 * their own date attributes, so it takes the attribute it claims to show —
 * {@link CommitFacts.authoredAt} for everything that counts work.
 */
export type CommitFacts = {
  readonly sha: string;
  /**
   * When the work was written — what every histogram over commits bins by, and
   * the same clock `git blame` hands the survival collector for its cohorts, so
   * "lines added in month M" and "lines belonging to cohort M" stay the same
   * lines.
   */
  readonly authoredAt: string;
  /**
   * When the commit became part of the history — the x coordinate of every
   * state sample, because that is when the repository looked like that.
   *
   * The author date can't serve there. Under a rebase or squash-merge workflow
   * it says when the work was written, which can be months before it landed,
   * and it does not increase along the first-parent chain — ollama's mainline
   * steps backwards by up to four months that way. Plotting a tree snapshot at
   * its author date drags today's line counts back into the middle of a stretch
   * the chart has already drawn, and every stacked area zigzags.
   */
  readonly committedAt: string;
  readonly authorEmail: string;
  readonly authorName: string;
  /** The lineage the commit is on, `undefined` off all of them. */
  readonly lineage: CommitLineage | undefined;
  /** collector name → facts from that collector's output */
  readonly factsByCollector: ReadonlyMap<string, readonly Fact[]>;
};

/** The commit's facts of one metric, whichever collector they come from. */
export function* factsOf(commit: CommitFacts, metric: string): Generator<Fact> {
  for (const facts of commit.factsByCollector.values()) {
    for (const fact of facts) {
      if (fact.metric === metric) {
        yield fact;
      }
    }
  }
}

export const hasMetric = (commit: CommitFacts, metric: string): boolean =>
  factsOf(commit, metric).some(() => true);

export const sumMetric = (commit: CommitFacts, metric: string): number =>
  factsOf(commit, metric).reduce((total, fact) => total + fact.value, 0);

/** Sums a metric's values by a key derived from each fact's categories. */
export const groupMetricBy = (
  commit: CommitFacts,
  metric: string,
  keyOf: (categories: Readonly<Record<string, string>>) => string,
): Record<string, number> => {
  const grouped: Record<string, number> = {};
  for (const fact of factsOf(commit, metric)) {
    const key = keyOf(fact.categories ?? {});
    grouped[key] = (grouped[key] ?? 0) + fact.value;
  }
  return grouped;
};

export const groupMetric = (
  commit: CommitFacts,
  metric: string,
  categoryKey: string,
): Record<string, number> =>
  groupMetricBy(
    commit,
    metric,
    (categories) => categories[categoryKey] ?? "(unknown)",
  );

/** Re-keys a numeric record, summing values whose new keys collide. */
export const sumByKey = (
  record: Record<string, number>,
  keyOf: (key: string) => string,
): Record<string, number> => {
  const merged: Record<string, number> = {};
  for (const [key, value] of Object.entries(record)) {
    const newKey = keyOf(key);
    merged[newKey] = (merged[newKey] ?? 0) + value;
  }
  return merged;
};
