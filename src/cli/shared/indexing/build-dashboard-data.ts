import path from "node:path";

import type { ResolvedConfig } from "../config.ts";
import { buildCommitRows } from "./build-dashboard-data/commit-rows.ts";
import { nameContributors } from "./build-dashboard-data/contributor-names.ts";
import { buildSurvivalSeries } from "./build-dashboard-data/survival-series.ts";
import {
  buildDependenciesSeries,
  buildDirectivesSeries,
  buildFileTypesSeries,
  buildLanguagesSeries,
  buildTopRules,
} from "./build-dashboard-data/tree-state-series.ts";
import type { CommitFacts } from "./commit-facts.ts";

/**
 * The instants the dashboard's time axes have to span.
 *
 * Both dates go in, because the two kinds of series are positioned by
 * different ones: the calendar has to reach back to the earliest day anyone
 * authored on, the timelines have to reach forward to the newest commit that
 * landed, and either clock can be the outer one at either end. Parsed rather
 * than compared as strings — ISO timestamps carry their own UTC offsets, so
 * lexicographic order is not chronological order.
 */
const spanOf = (
  commits: readonly CommitFacts[],
): { first: string | undefined; last: string | undefined } => {
  let first: string | undefined;
  let last: string | undefined;
  for (const commit of commits) {
    for (const date of [commit.authoredAt, commit.committedAt]) {
      if (!date) {
        continue;
      }
      if (first === undefined || Date.parse(date) < Date.parse(first)) {
        first = date;
      }
      if (last === undefined || Date.parse(date) > Date.parse(last)) {
        last = date;
      }
    }
  }
  return { first, last };
};

/**
 * Everything `dashboard.json` holds. Each dashboard declares the shape it reads
 * in its own `src/data.ts`, and `build-dashboard-data.contract.test.ts` fails
 * `pnpm lint:tsc` when the two part ways.
 */
export const buildDashboardData = ({
  repoRoot,
  config,
  commits,
  remoteUrl,
  generatedAt,
}: {
  readonly repoRoot: string;
  readonly config: ResolvedConfig;
  /** Oldest first. */
  readonly commits: readonly CommitFacts[];
  /** Browsable URL of `origin`, when the repo has one (see `remote.ts`). */
  readonly remoteUrl: string | undefined;
  /** When the index was built, as an ISO timestamp. */
  readonly generatedAt: string;
}) => {
  const names = nameContributors(config.resolveContributor, commits);
  const { commitRows, contributors } = buildCommitRows(commits, names);
  const span = spanOf(commits);

  return {
    generatedAt,
    config: {
      contributors: { maxInCharts: config.maxInCharts },
      charts: {
        weekStartsOn: config.weekStartsOn,
        // Left out entirely when empty, so unannotated dashboards ship no key
        ...(Object.keys(config.chartAnnotations).length > 0 && {
          annotations: config.chartAnnotations,
        }),
      },
      filePurposes: config.filePurposes.all,
    },
    repo: {
      // The remote is the name people know the repo by; the checkout directory
      // is whatever the machine happened to clone into ("analyzed" on CI).
      name: remoteUrl?.split("/").at(-1) ?? path.basename(repoRoot),
      remoteUrl,
      commitCount: commits.length,
      contributorCount: contributors.length,
      firstCommitDate: span.first,
      firstCommitSha: commits.at(0)?.sha.slice(0, 10),
      lastCommitDate: span.last,
      lastCommitSha: commits.at(-1)?.sha.slice(0, 10),
    },
    commits: commitRows,
    languages: buildLanguagesSeries(commits),
    fileTypes: buildFileTypesSeries(commits),
    directives: buildDirectivesSeries(commits),
    dependencies: buildDependenciesSeries(commits),
    topRules: buildTopRules(commits),
    survival: buildSurvivalSeries(
      commits,
      "survival.lines",
      names.survivalLabelOf,
    ),
    fileSurvival: buildSurvivalSeries(
      commits,
      "survival.files",
      names.survivalLabelOf,
    ),
    contributors,
  };
};
