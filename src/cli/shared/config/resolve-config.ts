import path from "node:path";

import { Predicate } from "effect";

import {
  builtInFilePurposes,
  type ChartId,
  chartIds,
  type ContributorKind,
  type FilePurpose,
  type FilePurposeRule,
  type WeekStart,
} from "../../../config.ts";
import {
  type AliasEntry,
  resolveContributor,
  type ResolvedContributor,
} from "../contributor-identity.ts";
import {
  builtInFilePurposeDetails,
  createFilePurposes,
  type FilePurposes,
} from "../file-purposes.ts";

export const defaultMaxInCharts = 8;

export const defaultWeekStartsOn: WeekStart = "monday";

/** Catalog folder, relative to the analyzed repository's root, unless configured otherwise. */
export const defaultCatalogDirName = ".repo-dive";

export type ResolvedConfig = {
  /**
   * Resolves a commit author's email (and optional name) to its canonical
   * contributor identity: alias groups fold to their first entry, GitHub
   * noreply addresses are prettified, `displayName`/`url` overrides are applied
   * and `kind` is taken from the config or derived from the identity.
   */
  readonly resolveContributor: (
    email: string,
    name?: string,
  ) => ResolvedContributor;
  /** How many contributors per-contributor charts keep before folding into "Other". */
  readonly maxInCharts: number;
  /** Which day calendar-shaped dashboard charts start the week on. */
  readonly weekStartsOn: WeekStart;
  /** Markdown notes rendered in a callout above the chart they are keyed by. */
  readonly chartAnnotations: Readonly<Partial<Record<ChartId, string>>>;
  /** What each file in the repository is for, and whether it counts as source. */
  readonly filePurposes: FilePurposes;
  /** Absolute path of the catalog folder for this repository. */
  readonly catalogPath: string;
  /**
   * The catalog's path relative to the repository root, in POSIX form and
   * without a trailing slash — or `undefined` when it sits outside the
   * repository, where no tool walking the repo can stumble into it.
   */
  readonly catalogRelativePath: string | undefined;
  /** Whether to warn about root ignore files that do not cover the catalog. */
  readonly checkIgnoreFiles: boolean;
};

export const configError = (message: string): Error =>
  new Error(`Invalid repo-dive config: ${message}`);

/** Reads a property by (variable) key — avoids literal index-signature access. */
const prop = (record: Record<string, unknown>, key: string): unknown =>
  record[key];

/** Reads a top-level section of the config; an omitted one reads as empty. */
const parseSection = (
  raw: Record<string, unknown>,
  key: string,
): Record<string, unknown> => {
  const section = prop(raw, key);
  if (section === undefined) {
    return {};
  }
  if (!Predicate.isObject(section)) {
    throw configError(`\`${key}\` must be an object.`);
  }
  return section;
};

const parseOptionalString = (
  value: unknown,
  label: string,
): string | undefined => {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string" || value.trim() === "") {
    throw configError(`${label} must be a non-empty string.`);
  }
  return value.trim();
};

const contributorKinds: readonly ContributorKind[] = ["human", "bot", "ai"];

const parseKind = (
  value: unknown,
  label: string,
): ContributorKind | undefined => {
  if (value === undefined) {
    return undefined;
  }
  for (const kind of contributorKinds) {
    if (value === kind) {
      return kind;
    }
  }
  throw configError(`${label} must be one of "human", "bot" or "ai".`);
};

const parseEmails = (rawEmails: unknown, at: string): string[] => {
  if (!Array.isArray(rawEmails) || rawEmails.length === 0) {
    throw configError(
      `${at} must be a non-empty array of emails, or an object with a non-empty \`emails\` array.`,
    );
  }
  return rawEmails.map((entry, entryIndex) => {
    if (typeof entry !== "string" || entry.trim() === "") {
      throw configError(
        `${at}\`.emails[${entryIndex}]\` must be a non-empty string.`,
      );
    }
    return entry.trim();
  });
};

/** Normalizes one alias group (array shorthand or rich object) to its parts. */
const parseAliasGroup = (
  group: unknown,
  groupIndex: number,
): {
  emails: string[];
  displayName: string | undefined;
  url: string | undefined;
  kind: ContributorKind | undefined;
} => {
  const at = `\`contributors.aliases[${groupIndex}]\``;
  if (Array.isArray(group)) {
    return {
      emails: parseEmails(group, at),
      displayName: undefined,
      url: undefined,
      kind: undefined,
    };
  }
  if (Predicate.isObject(group)) {
    return {
      emails: parseEmails(prop(group, "emails"), at),
      displayName: parseOptionalString(
        prop(group, "displayName"),
        `${at}\`.displayName\``,
      ),
      url: parseOptionalString(prop(group, "url"), `${at}\`.url\``),
      kind: parseKind(prop(group, "kind"), `${at}\`.kind\``),
    };
  }
  throw configError(
    `${at} must be a non-empty array of emails, or an object with a non-empty \`emails\` array.`,
  );
};

/** Validates the raw `contributors.aliases` and builds the email → group-metadata map. */
const buildAliasMap = (aliases: unknown): Map<string, AliasEntry> => {
  const map = new Map<string, AliasEntry>();
  if (aliases === undefined) {
    return map;
  }
  if (!Array.isArray(aliases)) {
    throw configError("`contributors.aliases` must be an array.");
  }
  for (const [groupIndex, group] of aliases.entries()) {
    const { emails, displayName, url, kind } = parseAliasGroup(
      group,
      groupIndex,
    );
    const [canonicalEmail] = emails;
    if (canonicalEmail === undefined) {
      continue;
    }
    const entry: AliasEntry = { canonicalEmail, displayName, url, kind };
    for (const email of emails) {
      const key = email.toLowerCase();
      const existing = map.get(key);
      if (
        existing !== undefined &&
        existing.canonicalEmail !== canonicalEmail
      ) {
        throw configError(
          `email "${email}" appears in more than one alias group.`,
        );
      }
      map.set(key, entry);
    }
  }
  return map;
};

const parseMaxInCharts = (value: unknown): number => {
  if (value === undefined) {
    return defaultMaxInCharts;
  }
  if (
    typeof value !== "number" ||
    !Number.isSafeInteger(value) ||
    value < 1 ||
    value > 100
  ) {
    throw configError(
      "`contributors.maxInCharts` must be an integer between 1 and 100.",
    );
  }
  return value;
};

const weekStarts: readonly WeekStart[] = ["monday", "sunday"];

const parseWeekStartsOn = (value: unknown): WeekStart => {
  if (value === undefined) {
    return defaultWeekStartsOn;
  }
  for (const weekStart of weekStarts) {
    if (value === weekStart) {
      return weekStart;
    }
  }
  throw configError('`charts.weekStartsOn` must be "monday" or "sunday".');
};

const parseChartAnnotations = (
  value: unknown,
): Partial<Record<ChartId, string>> => {
  if (value === undefined) {
    return {};
  }
  if (!Predicate.isObject(value)) {
    throw configError("`charts.annotations` must be an object.");
  }
  const annotations: Partial<Record<ChartId, string>> = {};
  for (const [key, markdown] of Object.entries(value)) {
    const chartId = chartIds.find((id) => id === key);
    if (chartId === undefined) {
      throw configError(
        `\`charts.annotations\` has an unknown chart id ${JSON.stringify(key)}; known ids: ${chartIds.join(", ")}.`,
      );
    }
    if (typeof markdown !== "string" || markdown.trim() === "") {
      throw configError(
        `\`charts.annotations.${chartId}\` must be a non-empty string.`,
      );
    }
    annotations[chartId] = markdown.trim();
  }
  return annotations;
};

const parseFilePurpose = (value: unknown, at: string): FilePurpose => {
  const builtIn = builtInFilePurposes.find((purpose) => purpose === value);
  if (builtIn !== undefined) {
    return builtIn;
  }
  if (!Predicate.isObject(value) || prop(value, "type") !== "custom") {
    throw configError(
      `\`${at}\` must be one of ${builtInFilePurposes.map((purpose) => JSON.stringify(purpose)).join(", ")}, or an object \`{ type: "custom", name, source }\`.`,
    );
  }
  const name = parseOptionalString(prop(value, "name"), `\`${at}.name\``);
  if (name === undefined) {
    throw configError(`\`${at}.name\` must be a non-empty string.`);
  }
  const source = prop(value, "source");
  if (typeof source !== "boolean") {
    throw configError(`\`${at}.source\` must be a boolean.`);
  }
  return { type: "custom", name, source };
};

const parseFilePurposeRules = (value: unknown): FilePurposeRule[] => {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw configError("`filePurposes.rules` must be an array.");
  }
  const builtInLabels = new Set(
    Object.values(builtInFilePurposeDetails).map((purpose) =>
      purpose.label.toLowerCase(),
    ),
  );
  /** Custom purpose name → the `source` the rules so far gave it. */
  const customSources = new Map<string, boolean>();
  return value.map((rule, index): FilePurposeRule => {
    const at = `filePurposes.rules[${index}]`;
    if (!Predicate.isObject(rule)) {
      throw configError(`\`${at}\` must be an object.`);
    }
    const paths = prop(rule, "paths");
    if (
      !Array.isArray(paths) ||
      paths.length === 0 ||
      paths.some((glob) => typeof glob !== "string" || glob.trim() === "")
    ) {
      throw configError(`\`${at}.paths\` must be a non-empty array of globs.`);
    }
    // An array of globs means any of them, so a negated one would match all the
    // rest of the repository rather than carve anything out.
    if (paths.some((glob: string) => glob.startsWith("!"))) {
      throw configError(
        `\`${at}.paths\` cannot negate a glob; put a rule for the exception ahead of this one.`,
      );
    }
    const purpose = parseFilePurpose(prop(rule, "purpose"), `${at}.purpose`);
    if (typeof purpose !== "string") {
      if (builtInLabels.has(purpose.name.toLowerCase())) {
        throw configError(
          `\`${at}.purpose.name\` ${JSON.stringify(purpose.name)} is taken by a built-in purpose.`,
        );
      }
      const earlierSource = customSources.get(purpose.name);
      if (earlierSource !== undefined && earlierSource !== purpose.source) {
        throw configError(
          `custom file purpose ${JSON.stringify(purpose.name)} must have one \`source\` value across all rules, or a band would mix source files with others.`,
        );
      }
      customSources.set(purpose.name, purpose.source);
    }
    return {
      paths: paths.flatMap((glob: unknown) =>
        typeof glob === "string" ? [glob] : [],
      ),
      purpose,
    };
  });
};

const parseFilePurposes = (raw: Record<string, unknown>): FilePurposes => {
  const section = parseSection(raw, "filePurposes");
  const skipBuiltInRules = prop(section, "skipBuiltInRules");
  if (skipBuiltInRules !== undefined && typeof skipBuiltInRules !== "boolean") {
    throw configError("`filePurposes.skipBuiltInRules` must be a boolean.");
  }
  return createFilePurposes({
    skipBuiltInRules: skipBuiltInRules ?? false,
    rules: parseFilePurposeRules(prop(section, "rules")),
  });
};

/**
 * Resolves `catalog.dir` against the repository root. `gc` deletes whole
 * subtrees under the result, so the two placements that would take the
 * repository down with them are rejected outright rather than trusted.
 */
const parseCatalogPath = (value: unknown, repoRoot: string): string => {
  if (
    value !== undefined &&
    (typeof value !== "string" || value.trim() === "")
  ) {
    throw configError("`catalog.dir` must be a non-empty string.");
  }
  const catalogPath = path.resolve(
    repoRoot,
    value === undefined ? defaultCatalogDirName : value.trim(),
  );
  if (catalogPath === path.resolve(repoRoot)) {
    throw configError("`catalog.dir` must not be the repository root itself.");
  }
  const relative = path.relative(repoRoot, catalogPath);
  if (relative === ".git" || relative.startsWith(`.git${path.sep}`)) {
    throw configError("`catalog.dir` must not be inside `.git`.");
  }
  return catalogPath;
};

/**
 * The catalog's location as seen from inside the repository, or `undefined`
 * when it is stored elsewhere — the case where nothing walking the repository
 * can trip over it.
 */
const relativeCatalogPath = (
  repoRoot: string,
  catalogPath: string,
): string | undefined => {
  const relative = path.relative(repoRoot, catalogPath);
  return relative === "" ||
    relative.startsWith("..") ||
    path.isAbsolute(relative)
    ? undefined
    : relative.split(path.sep).join("/");
};

const parseCheckIgnoreFiles = (value: unknown): boolean => {
  if (value === undefined) {
    return true;
  }
  if (typeof value !== "boolean") {
    throw configError("`catalog.checkIgnoreFiles` must be a boolean.");
  }
  return value;
};

/**
 * Validates a raw imported config value and turns it into a
 * {@link ResolvedConfig}. `repoRoot` is needed because the catalog's location
 * is configurable and only meaningful relative to the analyzed repository.
 *
 * Only the first problem is reported, so the order of the steps below decides
 * which one a config with several shows.
 */
export const resolveConfig = (
  raw: unknown,
  repoRoot: string,
): ResolvedConfig => {
  if (!Predicate.isObject(raw)) {
    throw configError("the default export must be an object.");
  }
  const contributors = parseSection(raw, "contributors");
  const aliases = buildAliasMap(prop(contributors, "aliases"));
  const maxInCharts = parseMaxInCharts(prop(contributors, "maxInCharts"));
  const charts = parseSection(raw, "charts");
  const weekStartsOn = parseWeekStartsOn(prop(charts, "weekStartsOn"));
  const chartAnnotations = parseChartAnnotations(prop(charts, "annotations"));
  const catalog = parseSection(raw, "catalog");
  const catalogPath = parseCatalogPath(prop(catalog, "dir"), repoRoot);
  const filePurposes = parseFilePurposes(raw);
  const checkIgnoreFiles = parseCheckIgnoreFiles(
    prop(catalog, "checkIgnoreFiles"),
  );

  return {
    resolveContributor: (email, name) =>
      resolveContributor(aliases, email, name),
    maxInCharts,
    weekStartsOn,
    chartAnnotations,
    filePurposes,
    catalogPath,
    catalogRelativePath: relativeCatalogPath(repoRoot, catalogPath),
    checkIgnoreFiles,
  };
};
