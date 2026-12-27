import { languageOfExtension } from "../../languages.ts";
import {
  type CommitFacts,
  factsOf,
  groupMetric,
  hasMetric,
  sumByKey,
} from "../commit-facts.ts";
import { composeSnapshotSeries } from "./compose-lineage-series.ts";

/** Living units by some label, split by the year each was authored. */
type YearsByLabel = Record<string, Record<string, number>>;

const addToYear = (
  yearsByLabel: YearsByLabel,
  label: string,
  year: string,
  value: number,
): void => {
  const years = (yearsByLabel[label] ??= {});
  years[year] = (years[year] ?? 0) + value;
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

/**
 * One survival series — living lines or living files, the same shape at two
 * grains: the units cross-tabulated by contributor, by extension and by
 * purpose, and the year each was authored, so the dashboard can split any of
 * those areas into year bands. Outputs collected before paths were kept say
 * nothing of purposes, and their rows carry no purpose fields.
 */
export const buildSurvivalSeries = (
  commits: readonly CommitFacts[],
  metric: "survival.lines" | "survival.files",
  /** Raw author email → the band it belongs to (see `contributor-names.ts`). */
  labelOf: (email: string) => string,
) =>
  withoutOutdatedSamples(
    composeSnapshotSeries(
      commits,
      (commit) => hasMetric(commit, metric),
      (commit) => {
        const byContributorYear: YearsByLabel = {};
        const byLanguageYear: YearsByLabel = {};
        const byPurposeYear: YearsByLabel = {};
        for (const { categories, value } of factsOf(commit, metric)) {
          const year = (categories?.["cohort"] ?? "").slice(0, 4) || "?";
          const label = labelOf(categories?.["author"] ?? "");
          addToYear(byContributorYear, label, year, value);
          // Survival facts stay keyed by extension — the raw truth — and are
          // relabelled here with the same map the languages collector uses, so
          // both halves of "Lines by language" name their stacks identically.
          const language = languageOfExtension(categories?.["extension"] ?? "");
          addToYear(byLanguageYear, language, year, value);
          const purpose = categories?.["purpose"];
          if (purpose !== undefined) {
            addToYear(byPurposeYear, purpose, year, value);
          }
        }
        return {
          byCohort: groupMetric(commit, metric, "cohort"),
          byContributor: sumByKey(
            groupMetric(commit, metric, "author"),
            labelOf,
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
    ),
  );
