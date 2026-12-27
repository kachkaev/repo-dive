import { languageOfExtension } from "../../languages.ts";
import {
  type CommitFacts,
  factsOf,
  groupMetric,
  groupMetricBy,
  hasMetric,
  sumByKey,
  sumMetric,
} from "../commit-facts.ts";
import { composeSnapshotSeries } from "./compose-lineage-series.ts";

/** Lines of source code by language. */
export const buildLanguagesSeries = (commits: readonly CommitFacts[]) =>
  composeSnapshotSeries(
    commits,
    (commit) => hasMetric(commit, "languages.lines"),
    (commit) => ({
      byLanguage: groupMetric(commit, "languages.lines", "language"),
    }),
  );

/** Comfortably more languages than the file-count chart names before "Other". */
const maxFileLanguagesInData = 15;

/** Files in the tree, their size and what languages they are in. */
export const buildFileTypesSeries = (commits: readonly CommitFacts[]) => {
  const allFileTypes = composeSnapshotSeries(
    commits,
    (commit) => hasMetric(commit, "files.count"),
    (commit) => ({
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
  return allFileTypes.map((row) => ({
    ...row,
    byLanguage: sumByKey(row.byLanguage, (language) =>
      namedFileLanguages.has(language) ? language : "Other",
    ),
  }));
};

/** Lint suppressions, TypeScript directives and to-do comments. */
export const buildDirectivesSeries = (commits: readonly CommitFacts[]) =>
  composeSnapshotSeries(
    commits,
    (commit) => hasMetric(commit, "directives.ts"),
    (commit) => {
      const lint = groupMetricBy(
        commit,
        "directives.lint",
        (categories) => `${categories["linter"]} ${categories["type"]}`,
      );
      const ts = groupMetric(commit, "directives.ts", "type");
      return {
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

/** Resolved and directly declared packages. */
export const buildDependenciesSeries = (commits: readonly CommitFacts[]) =>
  composeSnapshotSeries(
    commits,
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

/**
 * The most-suppressed lint rules at one commit. A rule silenced through both
 * linters' comments ranks by its total, and `byLinter` keeps each linter's
 * share so the dashboard can paint it in that linter's color.
 */
const topRulesOf = (
  commit: CommitFacts,
): Array<{ rule: string; count: number; byLinter: Record<string, number> }> => {
  const byRule = new Map<string, Record<string, number>>();
  for (const fact of factsOf(commit, "directives.lint")) {
    if (fact.value === 0) {
      continue;
    }
    const rule = fact.categories?.["rule"] ?? "(unknown)";
    const linter = fact.categories?.["linter"] ?? "eslint";
    const byLinter = byRule.get(rule) ?? {};
    byLinter[linter] = (byLinter[linter] ?? 0) + fact.value;
    byRule.set(rule, byLinter);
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

/** {@link topRulesOf} the newest commit whose directives were collected. */
export const buildTopRules = (commits: readonly CommitFacts[]) => {
  const latestWithDirectives = commits.findLast((commit) =>
    hasMetric(commit, "directives.lint"),
  );
  return latestWithDirectives ? topRulesOf(latestWithDirectives) : [];
};
