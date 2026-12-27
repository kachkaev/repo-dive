import type { Effect } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { ResolvedConfig } from "../../config.ts";
import type { ResolvedFilePurpose } from "../../file-purposes.ts";
import type { TreeBlob } from "../../git.ts";
import type { SamplingPolicy } from "../../sampling.ts";

type CollectContext = {
  readonly repoRoot: string;
  /** The catalog this run writes to — where content caches belong. */
  readonly catalogPath: string;
  readonly sha: string;
  /**
   * The collector's cache fingerprint for this run — a short hash of its
   * {@link Collector.version} and {@link Collector.cacheConfig} slice. Pass it
   * to content caches (e.g. `scanTreeWithBlobCache`) so cached results are
   * invalidated whenever the version or the relevant config changes.
   */
  readonly cacheKey: string;
  /**
   * Whether a repo path is a source file under the current file purposes — what
   * content-level collectors read and blame. See {@link Collector.scansSourceFiles}.
   */
  readonly isSourceFile: (filePath: string) => boolean;
  /**
   * Every file in the commit's tree. `scan` lists the tree at most once per
   * commit and shares the result between its collectors: on a large repository
   * the listing costs more than everything else a cached collector does.
   */
  readonly listTree: () => Effect.Effect<
    readonly TreeBlob[],
    Error,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  /** Present only for `worktree` collectors: a detached checkout of the commit. */
  readonly worktreePath?: string | undefined;
};

/**
 * One numeric value at an intersection of open-ended categories — the unit of
 * the metrics cube. Metric names are namespaced per collector by convention
 * (e.g. "churn.added"); category keys are free-form strings.
 */
export type Fact = {
  readonly metric: string;
  readonly value: number;
  readonly categories?: Readonly<Record<string, string>>;
};

/** What `index` hands {@link Collector.normalize} to read raw outputs with. */
export type NormalizeContext = {
  readonly classifyFile: (filePath: string) => ResolvedFilePurpose;
};

/**
 * A collector extracts one kind of raw snapshot from a commit (the map phase).
 * Its output is persisted verbatim into the catalog; normalization into the
 * metrics cube is a separate concern handled by the `index` command.
 */
export type Collector = {
  readonly name: string;
  /** One-line human description shown by `repo-dive collectors`. */
  readonly description: string;
  /** Bump to invalidate previously collected outputs of this collector. */
  readonly version: string;
  /**
   * The slice of resolved config that shapes this collector's *collected*
   * output, if any. It is folded together with {@link version} into the cache
   * fingerprint, so changing it re-collects this collector (and only this one)
   * on the next scan. Return a JSON-serializable value; omit for collectors
   * whose output does not depend on config. Config that only affects
   * `normalize` must NOT go here — `index` re-runs normalization every time.
   */
  readonly cacheConfig?: (config: ResolvedConfig) => unknown;
  /**
   * Whether the output covers exactly the commit's source files. Its fingerprint
   * then stays free of the file purpose rules, so its blob cache survives them;
   * `scan` instead re-collects a commit only once the rules change which of its
   * files are source.
   */
  readonly scansSourceFiles?: boolean;
  /**
   * What the collector needs: `log` — commit metadata/diffs only; `tree` —
   * object-database reads; `worktree` — a real checkout.
   */
  readonly strategy: "log" | "tree" | "worktree";
  /**
   * Which commits to run on by default. Expensive collectors sample; cheap
   * ones run everywhere. Overridable via `scan --sample`.
   */
  readonly defaultSampling: SamplingPolicy;
  readonly collect: (
    context: CollectContext,
  ) => Effect.Effect<unknown, Error, ChildProcessSpawner.ChildProcessSpawner>;
  /**
   * Optional bulk path: produce outputs for many commits in O(1) subprocesses
   * (e.g. one `git log` pass over the whole history). Commits missing from
   * the returned map fall back to per-commit collect().
   */
  readonly collectBatch?: (context: {
    readonly repoRoot: string;
    readonly shas: ReadonlySet<string>;
  }) => Effect.Effect<
    ReadonlyMap<string, unknown>,
    Error,
    ChildProcessSpawner.ChildProcessSpawner
  >;
  /**
   * Turns one raw output (as re-read from the catalog, hence `unknown`) into
   * facts for the cube. Pure and cheap: `index` re-runs it freely, so
   * normalization logic can improve without re-collecting.
   */
  readonly normalize: (
    raw: unknown,
    context: NormalizeContext,
  ) => readonly Fact[];
};

/**
 * Whether a collector describes the *state of the tree* at a commit rather than
 * facts about the commit itself. Such snapshots are only meaningful on the
 * mainline (the first-parent chain, extended backwards across founding
 * grafts — see `listLineages` in lineages.ts): a commit that lives on a side
 * branch — or that arrived with a foreign history absorbed mid-life by an
 * unrelated-histories merge — carries a tree that was never the repository's
 * state, so charting it puts a cliff into every timeline.
 */
export const describesTreeState = (collector: Collector): boolean =>
  collector.strategy !== "log";

/**
 * YYYY-MM of a unix timestamp in UTC — the age-cohort key the survival
 * collectors bin by, shared so lines and files land in identical cohorts.
 */
export const cohortMonthOf = (unixSeconds: number): string => {
  const date = new Date(unixSeconds * 1000);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
};
