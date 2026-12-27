import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Console, DateTime, Effect, FileSystem, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import type { ContributorKind } from "../../config.ts";
import {
  builtInCollectors,
  describesTreeState,
  type Fact,
} from "./collectors.ts";
import {
  loadConfig,
  normalizeContributorName,
  type ResolvedConfig,
} from "./config.ts";
import { resolveRepoRoot } from "./git.ts";
import { listCommits } from "./git-history.ts";
import { warnAboutIgnoreFiles } from "./ignore-files.ts";
import {
  composeLineageSeries,
  type LineageSnapshot,
} from "./indexing/compose-lineage-series.ts";
import { inferAliases } from "./indexing/infer-aliases.ts";
import { parseIdentity } from "./indexing/parse-identity.ts";
import { readMailmap } from "./indexing/read-mailmap.ts";
import { readRemoteUrl } from "./indexing/remote.ts";
import { languageOfExtension } from "./languages.ts";
import { listLineages } from "./lineages.ts";
import { parseJsonOrUndefined } from "./parse-json-or-undefined.ts";

class NoCollectedCommitsError extends Schema.TaggedError<NoCollectedCommitsError>()(
  "NoCollectedCommitsError",
  {
    commitsPath: Schema.String,
  },
) {
  override get message(): string {
    return `No collected commits found in ${this.commitsPath} — run \`repo-dive scan\` first.`;
  }
}

/**
 * Series labels non-human contributors fold into in survival data. The
 * dashboard matches these literal strings to color the bands with the
 * reserved kind colors, so change them in both places or not at all.
 */
const kindGroupLabels = { bot: "Bots", ai: "AI agents" } as const;

/** Comfortably more languages than the file-count chart names before "Other". */
const maxFileLanguagesInData = 15;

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
type CommitFacts = {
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
  /** collector name → facts from that collector's output */
  readonly factsByCollector: ReadonlyMap<string, readonly Fact[]>;
};

const sumMetric = (
  commit: CommitFacts,
  metric: string,
  filter?: (categories: Readonly<Record<string, string>>) => boolean,
): number => {
  let total = 0;
  for (const facts of commit.factsByCollector.values()) {
    for (const fact of facts) {
      if (
        fact.metric === metric &&
        (filter === undefined || filter(fact.categories ?? {}))
      ) {
        total += fact.value;
      }
    }
  }
  return total;
};

/** Sums a metric's values by a key derived from each fact's categories. */
const groupMetricBy = (
  commit: CommitFacts,
  metric: string,
  keyOf: (categories: Readonly<Record<string, string>>) => string,
): Record<string, number> => {
  const grouped: Record<string, number> = {};
  for (const facts of commit.factsByCollector.values()) {
    for (const fact of facts) {
      if (fact.metric !== metric) {
        continue;
      }

      const key = keyOf(fact.categories ?? {});
      grouped[key] = (grouped[key] ?? 0) + fact.value;
    }
  }
  return grouped;
};

const groupMetric = (
  commit: CommitFacts,
  metric: string,
  categoryKey: string,
): Record<string, number> =>
  groupMetricBy(
    commit,
    metric,
    (categories) => categories[categoryKey] ?? "(unknown)",
  );

const hasMetric = (commit: CommitFacts, metric: string): boolean =>
  commit.factsByCollector
    .values()
    .some((facts) => facts.some((fact) => fact.metric === metric));

/**
 * The most-suppressed lint rules at one commit. A rule silenced through both
 * linters' comments ranks by its total, and `byLinter` keeps each linter's
 * share so the dashboard can paint it in that linter's color.
 */
const topRulesOf = (
  commit: CommitFacts,
): Array<{ rule: string; count: number; byLinter: Record<string, number> }> => {
  const byRule = new Map<string, Record<string, number>>();
  for (const facts of commit.factsByCollector.values()) {
    for (const fact of facts) {
      if (fact.metric !== "directives.lint" || fact.value === 0) {
        continue;
      }
      const rule = fact.categories?.["rule"] ?? "(unknown)";
      const linter = fact.categories?.["linter"] ?? "eslint";
      const byLinter = byRule.get(rule) ?? {};
      byLinter[linter] = (byLinter[linter] ?? 0) + fact.value;
      byRule.set(rule, byLinter);
    }
  }
  return byRule
    .entries()
    .map(([rule, byLinter]) => ({
      rule,
      count: Object.values(byLinter).reduce((sum, value) => sum + value, 0),
      byLinter,
    }))
    .toArray()
    .toSorted((left, right) => right.count - left.count)
    .slice(0, 20);
};

/** Re-keys a numeric record, summing values whose new keys collide. */
const sumByKey = (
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
 * Older outputs that fall inside the range `scan` has renewed. It walks newest
 * first, so what is older than the first renewed sample is simply still to come,
 * and keeps the chart drawn until then, if with a step where it meets the renewed
 * part of "Number of files". Any older output still among the renewed ones was
 * left out of the current sampling plan, and nothing would ever replace it.
 */
const withoutOutdatedSamples = <Row extends { byPurpose?: unknown }>(
  rows: readonly Row[],
): Row[] => {
  const firstRenewed = rows.findIndex((row) => row.byPurpose !== undefined);
  return firstRenewed === -1
    ? [...rows]
    : rows.filter(
        (row, index) => index < firstRenewed || row.byPurpose !== undefined,
      );
};
const buildDashboardData = (
  repoRoot: string,
  commits: readonly CommitFacts[], // oldest first
  config: ResolvedConfig,
  /** Browsable URL of `origin`, when the repo has one (see `remote.ts`). */
  remoteUrl: string | undefined,
  /**
   * Which lineage a snapshot commit belongs to (index + contribution window
   * end), `undefined` off the lineages. Tree-state series are composed as the
   * sum of parallel lineages — see `compose-lineage-series.ts`.
   */
  lineageOf: (sha: string) => { index: number; endsAtMs: number } | undefined,
  /** When the index was built, as an ISO timestamp. */
  generatedAt: string,
) => {
  // Every identity resolves through here, so the alias groups the history
  // spells out on its own reach every chart alike — see `infer-aliases.ts`.
  const resolveContributor = inferAliases(
    config.resolveContributor,
    commits.map((commit) => ({
      name: commit.authorName,
      email: commit.authorEmail,
    })),
  );

  /**
   * Rows of one tree-state series: eligible snapshots tagged with their
   * lineage, summed across the lineages alive at each instant. For a repo
   * with a single lineage (no founding graft) this is exactly the plain
   * filter-and-map it replaces.
   */
  const composeSeries = <Row extends { sha: string; date: string }>(
    eligible: (commit: CommitFacts) => boolean,
    toRow: (commit: CommitFacts) => Row,
  ): Row[] =>
    composeLineageSeries(
      commits.flatMap((commit): Array<LineageSnapshot<Row>> => {
        if (!eligible(commit)) {
          return [];
        }
        const lineage = lineageOf(commit.sha);
        return lineage === undefined
          ? []
          : [
              {
                row: toRow(commit),
                lineage: lineage.index,
                lineageEndsAtMs: lineage.endsAtMs,
              },
            ];
      }),
    );
  /** The raw `"Name <email>"` trailers on a commit, in the order git listed them. */
  const coAuthorsOf = (commit: CommitFacts): string[] =>
    commit.factsByCollector
      .values()
      .toArray()
      .flat()
      .filter((fact) => fact.metric === "commits.coAuthor")
      .map((fact) => fact.categories?.["coAuthor"] ?? "");

  /**
   * A co-author resolved the same way an author is. An identity with no email
   * (a bare `Co-authored-by: Some Name`) keys off its name instead, so those
   * don't all collapse into one empty-email bucket.
   */
  const resolveCoAuthor = (identity: string) => {
    const { name, email } = parseIdentity(identity);
    return {
      name,
      resolved: resolveContributor(email || name, name),
    };
  };

  const span = spanOf(commits);

  const languages = composeSeries(
    (commit) => hasMetric(commit, "languages.lines"),
    (commit) => ({
      sha: commit.sha.slice(0, 10),
      date: commit.committedAt,
      byLanguage: groupMetric(commit, "languages.lines", "language"),
    }),
  );

  const allFileTypes = composeSeries(
    (commit) => hasMetric(commit, "files.count"),
    (commit) => ({
      sha: commit.sha.slice(0, 10),
      date: commit.committedAt,
      totalFiles: sumMetric(commit, "files.count"),
      totalBytes: sumMetric(commit, "files.bytes"),
      // Every file in the tree, so the file-count timeline covers what git
      // tracks where the line-count one covers source files.
      byLanguage: sumByKey(
        groupMetric(commit, "files.count", "extension"),
        languageOfExtension,
      ),
    }),
  );
  // A tree can hold dozens of extensions, at every commit, while the chart names
  // a handful: folding the long tail keeps the report from paying for all of them.
  const namedFileLanguages = new Set(
    Object.entries(allFileTypes.at(-1)?.byLanguage ?? {})
      .toSorted(([, left], [, right]) => right - left)
      .slice(0, maxFileLanguagesInData)
      .map(([language]) => language),
  );
  const fileTypes = allFileTypes.map((row) => ({
    ...row,
    byLanguage: sumByKey(row.byLanguage, (language) =>
      namedFileLanguages.has(language) ? language : "Other",
    ),
  }));

  const directives = composeSeries(
    (commit) => hasMetric(commit, "directives.ts"),
    (commit) => {
      const lint = groupMetricBy(
        commit,
        "directives.lint",
        (categories) => `${categories["linter"]} ${categories["type"]}`,
      );
      const ts = groupMetric(commit, "directives.ts", "type");
      return {
        sha: commit.sha.slice(0, 10),
        date: commit.committedAt,
        eslintNextLine: lint["eslint next-line"] ?? 0,
        eslintLine: lint["eslint line"] ?? 0,
        eslintBlocks: lint["eslint block"] ?? 0,
        oxlintNextLine: lint["oxlint next-line"] ?? 0,
        oxlintLine: lint["oxlint line"] ?? 0,
        oxlintBlocks: lint["oxlint block"] ?? 0,
        blockCoveredLines: sumMetric(
          commit,
          "directives.lintBlockCoveredLines",
        ),
        tsIgnore: ts["ignore"] ?? 0,
        tsExpectError: ts["expectError"] ?? 0,
        tsNocheck: ts["nocheck"] ?? 0,
        todos: sumMetric(commit, "todos.count"),
      };
    },
  );

  const dependencies = composeSeries(
    (commit) =>
      // A commit the collector scanned but found neither a lockfile nor a
      // package.json in carries only `dependencies.scanned`; it still belongs
      // on the chart as a zero, so "collected, no dependencies" stays distinct
      // from an unscanned gap. A repo can also declare dependencies in a
      // package.json before any lockfile exists, so manifests count too.
      hasMetric(commit, "dependencies.resolved") ||
      hasMetric(commit, "dependencies.manifest") ||
      hasMetric(commit, "dependencies.scanned"),
    (commit) => {
      const byKind = groupMetric(commit, "dependencies.direct", "kind");
      return {
        sha: commit.sha.slice(0, 10),
        date: commit.committedAt,
        resolved: sumMetric(commit, "dependencies.resolved"),
        manifestCount: sumMetric(commit, "dependencies.manifest"),
        directProd: byKind["prod"] ?? 0,
        directDev: byKind["dev"] ?? 0,
        directOptional: byKind["optional"] ?? 0,
        byPackageManager: groupMetric(
          commit,
          "dependencies.resolved",
          "packageManager",
        ),
      };
    },
  );

  const latestWithDirectives = commits.findLast((commit) =>
    hasMetric(commit, "directives.lint"),
  );
  const topRules = latestWithDirectives ? topRulesOf(latestWithDirectives) : [];

  // Non-human contributors fold into one series per kind in the survival
  // charts: individual bots/agents rarely matter there, and grouping them
  // server-side lets the dashboard color the bands with the reserved kind
  // colors without needing a label → kind mapping of its own.
  //
  // Survival facts carry only the author's email, so both halves of a band's
  // label have to come back from the commits. Kind derivation reads the name —
  // "Claude <noreply@anthropic.com>" is an AI agent by its name alone — and the
  // bands humans get are named after the person rather than their address, so a
  // published report doesn't spell out an address for every top contributor.
  // Feeding the names the commits already carry makes a band fold, and read,
  // exactly the way the contributors list treats the same person.

  /**
   * The name as spelled on this commit (author line or trailer): a configured
   * displayName wins, otherwise the observed spelling, tidied so a bot's
   * `[bot]` suffix doesn't double up with its kind badge. Falls back to the
   * resolved label (the canonical email's username) for an identity git never
   * spelled a name for.
   */
  const nameOf = (
    resolved: ReturnType<typeof resolveContributor>,
    observedName: string,
  ): string =>
    resolved.displayName ??
    (observedName ? normalizeContributorName(observedName) : resolved.label);

  /** Raw email → the name git spelled beside it, for kind derivation. */
  const nameByEmail = new Map<string, string>();
  /**
   * Canonical email → the name that identity's chart bands carry. Keyed by the
   * canonical email so every alias of one person names the same band, and
   * written in commit order (oldest first) so the newest spelling wins — the
   * rule the contributors list below follows too.
   */
  const nameByCanonicalEmail = new Map<string, string>();
  for (const commit of commits) {
    if (!commit.authorName) {
      continue;
    }
    nameByEmail.set(commit.authorEmail.toLowerCase(), commit.authorName);
    const resolved = resolveContributor(commit.authorEmail, commit.authorName);
    nameByCanonicalEmail.set(
      resolved.canonicalEmail.toLowerCase(),
      nameOf(resolved, commit.authorName),
    );
  }

  const survivalLabelOf = (email: string): string => {
    const resolved = resolveContributor(
      email,
      nameByEmail.get(email.toLowerCase()),
    );
    if (resolved.kind !== "human") {
      return kindGroupLabels[resolved.kind];
    }
    // Two people who spell their name identically share a band, the way the
    // kind groups above do — a name is what the chart shows, so it is also what
    // it can tell apart. `contributors.aliases` is the lever for splitting or
    // merging them on purpose, and the contributors table still lists each of
    // them with their own email. The label covers the person git blame credits
    // lines to whose own commits were never sampled: no name was ever observed.
    return (
      nameByCanonicalEmail.get(resolved.canonicalEmail.toLowerCase()) ??
      resolved.label
    );
  };

  /**
   * One survival series — living lines or living files, the same shape at two
   * grains: the units cross-tabulated by contributor, by extension and by
   * purpose, and the year each was authored, so the dashboard can split any of
   * those areas into year bands. Outputs collected before paths were kept say
   * nothing of purposes, and their rows carry no purpose fields.
   */
  const survivalSeriesOf = (metric: "survival.lines" | "survival.files") =>
    composeSeries(
      (commit) => hasMetric(commit, metric),
      (commit) => {
        const byContributorYear: Record<string, Record<string, number>> = {};
        const byLanguageYear: Record<string, Record<string, number>> = {};
        const byPurposeYear: Record<string, Record<string, number>> = {};
        for (const facts of commit.factsByCollector.values()) {
          for (const fact of facts) {
            if (fact.metric !== metric) {
              continue;
            }
            const label = survivalLabelOf(fact.categories?.["author"] ?? "");
            const year = (fact.categories?.["cohort"] ?? "").slice(0, 4) || "?";
            const byYear = (byContributorYear[label] ??= {});
            byYear[year] = (byYear[year] ?? 0) + fact.value;
            // Survival facts stay keyed by extension — the raw truth — and are
            // relabelled here with the same map the languages collector uses, so
            // both halves of "Lines by language" name their stacks identically.
            const language = languageOfExtension(
              fact.categories?.["extension"] ?? "",
            );
            const languageYears = (byLanguageYear[language] ??= {});
            languageYears[year] = (languageYears[year] ?? 0) + fact.value;
            const purpose = fact.categories?.["purpose"];
            if (purpose !== undefined) {
              const purposeYears = (byPurposeYear[purpose] ??= {});
              purposeYears[year] = (purposeYears[year] ?? 0) + fact.value;
            }
          }
        }
        return {
          sha: commit.sha.slice(0, 10),
          date: commit.committedAt,
          byCohort: groupMetric(commit, metric, "cohort"),
          byContributor: sumByKey(
            groupMetric(commit, metric, "author"),
            survivalLabelOf,
          ),
          byContributorYear,
          byLanguage: sumByKey(
            groupMetric(commit, metric, "extension"),
            languageOfExtension,
          ),
          byLanguageYear,
          ...(Object.keys(byPurposeYear).length > 0 && {
            byPurpose: groupMetric(commit, metric, "purpose"),
            byPurposeYear,
          }),
        };
      },
    );

  const survival = withoutOutdatedSamples(survivalSeriesOf("survival.lines"));
  const fileSurvival = withoutOutdatedSamples(
    survivalSeriesOf("survival.files"),
  );

  // One entry per person, whether they authored commits, only ever helped
  // with someone else's, or both — humans, bots and AI agents alike. The list
  // holds identities and nothing else: commit rows point into it, and the
  // dashboard tallies, ranks and caps contributors over whatever range of the
  // history it shows — totals precomputed here would only fit one range of
  // them. For the same reason nobody is left out: whoever leads the last
  // twelve months is often nowhere near the top of the whole history.
  type Contributor = {
    /** Position in the list — what commit rows refer to this entry by. */
    index: number;
    email: string;
    name: string;
    url: string | undefined;
    kind: ContributorKind;
  };
  const contributorMap = new Map<string, Contributor>();

  /**
   * Fetches or creates a contributor's entry.
   *
   * Humans key off their canonical email alone, so an alias group folds every
   * spelling of one person together. Bots and AI agents key off their name too:
   * they share vendor noreply addresses — "Claude Fable 5" and "Claude Opus
   * 4.8" are both `<noreply@anthropic.com>` — and for them the name carries the
   * identity worth telling apart. Giving such a group a `displayName` in the
   * config merges them back into one.
   */
  const contributorFor = (
    resolved: ReturnType<typeof resolveContributor>,
    observedName: string,
  ): Contributor => {
    const email = resolved.canonicalEmail.toLowerCase();
    // A human goes by the name on their own commits, as their survival bands
    // do, so a trailer that spells it differently doesn't rename them.
    const name =
      (resolved.kind === "human"
        ? nameByCanonicalEmail.get(email)
        : undefined) ?? nameOf(resolved, observedName);
    const key =
      resolved.kind === "human" ? email : `${name.toLowerCase()}\u{1F}${email}`;
    const contributor = contributorMap.get(key) ?? {
      index: contributorMap.size,
      email: resolved.canonicalEmail,
      name,
      url: resolved.url,
      kind: resolved.kind,
    };
    // Someone who only ever co-authored keeps the latest spelling of the
    // trailers; a non-human's is pinned by its key.
    contributor.name = name;
    contributorMap.set(key, contributor);
    return contributor;
  };

  // A histogram over commits, so it bins by the author date: the calendar,
  // the monthly bars and the churn bars all count work, and churn in
  // particular has to line up with the survival cohorts above, which `git
  // blame` reports on that same clock.
  //
  // No monthly rollup is written: every field of one (commits, AI-assisted
  // commits, added, deleted) is a group-by-month sum over these rows, which
  // the dashboard already loads in full for the commit calendar. Shipping both
  // meant two aggregations to keep in step for no data the second one added.
  // Per-contributor totals are left to the dashboard on the same grounds.
  const commitRows = commits.map((commit) => {
    // Resolve first so aliases of one person land in a single entry.
    const author = resolveContributor(commit.authorEmail, commit.authorName);
    const contributor = contributorFor(author, commit.authorName).index;
    const coAuthors = coAuthorsOf(commit).map(resolveCoAuthor);

    // Only cross-kind help is recorded: a human thanking a human (or one agent
    // crediting another) is ordinary collaboration, and what the contributors
    // chart shows is the traffic *between* kinds. Crediting yourself is
    // same-kind by definition, so that one check covers it too. The set dedupes
    // a trailer repeated within one commit — help given twice is still one
    // commit helped.
    const helpers = new Set<number>();
    for (const { name, resolved } of coAuthors) {
      if (resolved.kind !== author.kind) {
        helpers.add(contributorFor(resolved, name).index);
      }
    }

    return {
      sha: commit.sha.slice(0, 10),
      date: commit.authoredAt,
      contributor,
      kind: author.kind,
      ai: coAuthors.some(({ resolved }) => resolved.kind === "ai"),
      added: sumMetric(commit, "churn.added"),
      deleted: sumMetric(commit, "churn.deleted"),
      // Left out when empty, which is most commits, so the JSON stays lean.
      ...(helpers.size > 0 && { helpers: [...helpers] }),
    };
  });

  // Map order is insertion order, which is index order.
  const contributors = contributorMap
    .values()
    .map(({ email, name, url, kind }) => ({ email, name, url, kind }))
    .toArray();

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
      contributorCount: contributorMap.size,
      firstCommitDate: span.first,
      firstCommitSha: commits.at(0)?.sha.slice(0, 10),
      lastCommitDate: span.last,
      lastCommitSha: commits.at(-1)?.sha.slice(0, 10),
    },
    commits: commitRows,
    languages,
    fileTypes,
    directives,
    dependencies,
    topRules,
    survival,
    fileSurvival,
    contributors,
  };
};

const writeSqlite = (
  dbPath: string,
  commits: readonly CommitFacts[],
): number => {
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA journal_mode = WAL");
    db.exec(`
      CREATE TABLE commits (
        sha TEXT PRIMARY KEY,
        authored_at TEXT NOT NULL,
        committed_at TEXT NOT NULL,
        author_email TEXT NOT NULL,
        author_name TEXT NOT NULL
      );
      CREATE TABLE facts (
        id INTEGER PRIMARY KEY,
        commit_sha TEXT NOT NULL REFERENCES commits (sha),
        collector TEXT NOT NULL,
        metric TEXT NOT NULL,
        value REAL NOT NULL,
        categories TEXT NOT NULL DEFAULT '{}'
      );
      CREATE INDEX facts_by_metric ON facts (metric, commit_sha);
      CREATE INDEX facts_by_collector ON facts (collector);
    `);

    const insertCommit = db.prepare(
      "INSERT INTO commits (sha, authored_at, committed_at, author_email, author_name) VALUES (?, ?, ?, ?, ?)",
    );
    const insertFact = db.prepare(
      "INSERT INTO facts (commit_sha, collector, metric, value, categories) VALUES (?, ?, ?, ?, ?)",
    );

    let factCount = 0;
    db.exec("BEGIN");
    for (const commit of commits) {
      insertCommit.run(
        commit.sha,
        commit.authoredAt,
        commit.committedAt,
        commit.authorEmail,
        commit.authorName,
      );
      for (const [collector, facts] of commit.factsByCollector) {
        for (const fact of facts) {
          insertFact.run(
            commit.sha,
            collector,
            fact.metric,
            fact.value,
            JSON.stringify(fact.categories ?? {}),
          );
          factCount += 1;
        }
      }
    }
    db.exec("COMMIT");
    return factCount;
  } finally {
    db.close();
  }
};

export const runIndex = Effect.fn("runIndex")(function* ({
  repoPath,
}: {
  readonly repoPath: string;
}): Effect.fn.Return<
  void,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const config = yield* loadConfig(repoRoot);
  const catalogPath = config.catalogPath;
  const commitsPath = path.join(catalogPath, "commits");
  const registry = new Map(
    builtInCollectors.map((collector) => [collector.name, collector]),
  );

  const gitCommits = yield* listCommits(repoRoot);
  const lineages = yield* listLineages(repoRoot);
  /** sha → its lineage's index and contribution window end. */
  const lineageBySha = new Map<string, { index: number; endsAtMs: number }>();
  for (const [index, lineage] of lineages.entries()) {
    for (const sha of lineage.shas) {
      lineageBySha.set(sha, { index, endsAtMs: lineage.endsAtMs });
    }
  }
  const remoteUrl = yield* readRemoteUrl(repoRoot);
  const fs = yield* FileSystem.FileSystem;
  const catalogShas = new Set(
    yield* fs
      .readDirectory(commitsPath)
      .pipe(Effect.orElseSucceed((): string[] => [])),
  );

  // Oldest first so every derived series is naturally chronological, ordered
  // by the very committer date snapshots are plotted against: `git log` order
  // almost always agrees, but a skewed clock can put it out of step, and a
  // timeline whose x coordinate moves backwards draws as a zigzag rather than
  // a curve. Reversed before sorting, so commits sharing a committer date (a
  // rebased batch lands with one) keep git's parent-before-child order.
  const orderedCommits = gitCommits
    .toReversed()
    .filter((commit) => catalogShas.has(commit.hash))
    .toSorted(
      (left, right) =>
        Date.parse(left.committerDate) - Date.parse(right.committerDate),
    );

  if (orderedCommits.length === 0) {
    return yield* new NoCollectedCommitsError({ commitsPath });
  }

  // Concurrent reads still land in input (chronological) order — forEach
  // preserves element order in the collected results.
  const readOutcomes = yield* Effect.forEach(
    orderedCommits,
    (commit) =>
      Effect.gen(function* () {
        const commitDir = path.join(commitsPath, commit.hash);
        const onMainline = lineageBySha.has(commit.hash);
        const factsByCollector = new Map<string, readonly Fact[]>();
        let unknownCollectorDirs = 0;
        let offMainlineSnapshots = 0;
        let incompleteOutputs = 0;
        for (const collectorName of yield* fs.readDirectory(commitDir)) {
          const collector = registry.get(collectorName);
          if (!collector) {
            unknownCollectorDirs += 1;
            continue;
          }
          // Snapshots taken off the mainline (by an older version of this
          // tool, or before a rebase moved the commit aside) would show up
          // as cliffs in every timeline. Leave them in the catalog but out
          // of the cube.
          if (!onMainline && describesTreeState(collector)) {
            offMainlineSnapshots += 1;
            continue;
          }
          const text = yield* fs
            .readFileString(path.join(commitDir, collectorName, "output.json"))
            .pipe(
              Effect.catchReason(
                "PlatformError",
                "NotFound",
                () => Effect.undefined,
              ),
            );
          const raw =
            text === undefined ? undefined : parseJsonOrUndefined(text);
          // A scan cut short can leave a collector folder without its output,
          // and catalogs from before writes became atomic can hold a
          // truncated one. Neither should cost the rest of the cube.
          if (raw === undefined) {
            incompleteOutputs += 1;
            continue;
          }
          const facts = yield* Effect.try(() =>
            collector.normalize(raw, {
              classifyFile: config.filePurposes.classify,
            }),
          );
          factsByCollector.set(collectorName, facts);
        }
        const facts: CommitFacts = {
          sha: commit.hash,
          authoredAt: commit.authorDate,
          committedAt: commit.committerDate,
          authorEmail: commit.authorEmail,
          authorName: commit.authorName,
          factsByCollector,
        };
        return {
          facts,
          unknownCollectorDirs,
          offMainlineSnapshots,
          incompleteOutputs,
        };
      }),
    { concurrency: 16 },
  );

  // Facts keep identities as they were collected; they go through the current
  // `.mailmap` here, the way `listCommits` reads commit authors through it —
  // see `read-mailmap.ts`.
  const remapIdentities = yield* readMailmap(
    repoRoot,
    readOutcomes
      .values()
      .flatMap(({ facts }) =>
        facts.factsByCollector
          .values()
          .flatMap((collectorFacts) => collectorFacts.values()),
      ),
  );
  const commitFacts = readOutcomes.map(({ facts }): CommitFacts =>
    remapIdentities === undefined
      ? facts
      : {
          ...facts,
          factsByCollector: new Map(
            facts.factsByCollector
              .entries()
              .map(([collector, collectorFacts]) => [
                collector,
                collectorFacts.map(remapIdentities),
              ]),
          ),
        },
  );
  const unknownCollectorDirs = readOutcomes.reduce(
    (total, outcome) => total + outcome.unknownCollectorDirs,
    0,
  );
  const offMainlineSnapshots = readOutcomes.reduce(
    (total, outcome) => total + outcome.offMainlineSnapshots,
    0,
  );
  const incompleteOutputs = readOutcomes.reduce(
    (total, outcome) => total + outcome.incompleteOutputs,
    0,
  );

  const indexDir = path.join(catalogPath, "index");
  yield* fs.makeDirectory(indexDir, { recursive: true });

  const dbPath = path.join(indexDir, "metrics.sqlite");
  yield* fs.remove(dbPath, { force: true });
  const factCount = yield* Effect.try(() => writeSqlite(dbPath, commitFacts));

  const dashboardData = buildDashboardData(
    repoRoot,
    commitFacts,
    config,
    remoteUrl,
    (sha) => lineageBySha.get(sha),
    DateTime.formatIso(yield* DateTime.now),
  );
  const dashboardPath = path.join(indexDir, "dashboard.json");
  yield* fs.writeFileString(dashboardPath, JSON.stringify(dashboardData));

  yield* Console.log(
    [
      `Indexed ${commitFacts.length} commits into ${factCount} facts.`,
      `Cube: ${dbPath}`,
      `Dashboard data: ${dashboardPath}`,
      ...(unknownCollectorDirs > 0
        ? [
            `Skipped ${unknownCollectorDirs} outputs from unknown collectors (see \`gc --stale\`).`,
          ]
        : []),
      ...(offMainlineSnapshots > 0
        ? [
            `Skipped ${offMainlineSnapshots} tree snapshots taken off the lineages.`,
          ]
        : []),
      ...(incompleteOutputs > 0
        ? [
            `Skipped ${incompleteOutputs} incomplete outputs left by an interrupted scan.`,
          ]
        : []),
    ].join("\n"),
  );

  yield* warnAboutIgnoreFiles({ repoRoot, config });
});
