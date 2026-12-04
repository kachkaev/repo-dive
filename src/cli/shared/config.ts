import { access } from "node:fs/promises";
import { registerHooks } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";

import { Effect, Predicate, Schema } from "effect";

import {
  builtInFilePurposes,
  type ChartId,
  chartIds,
  type ContributorKind,
  type FilePurpose,
  type FilePurposeRule,
  type WeekStart,
} from "../../config.ts";
import { causeMessage } from "./cause-message.ts";
import {
  builtInFilePurposeDetails,
  createFilePurposes,
  type FilePurposes,
} from "./file-purposes.ts";

/** "12345+alice@users.noreply.github.com" → "alice"; other emails unchanged. */
export const prettifyAuthorEmail = (email: string): string => {
  const match = /^(?:\d+\+)?([^@]+)@users\.noreply\.github\.com$/.exec(email);
  return match?.[1] ?? email;
};

/**
 * The username an address is built around: `alice@example.com` → `alice`. What
 * a chart falls back to when nobody's name is known, so a published report
 * names people without spelling out an address anyone can scrape.
 *
 * `undefined` when there is no username to take — an identity that is not an
 * address at all (a bare `Co-authored-by: Some Name`, or an already-prettified
 * noreply handle), which is then shown as it stands.
 */
export const usernameFromEmail = (email: string): string | undefined => {
  const at = email.indexOf("@");
  return at > 0 ? email.slice(0, at) : undefined;
};

/** Config file names, in resolution order. First match wins. */
const configFileNames = [
  "repo-dive.config.ts",
  "repo-dive.config.mts",
  "repo-dive.config.mjs",
  "repo-dive.config.js",
];

export const defaultMaxInCharts = 8;

export const defaultWeekStartsOn: WeekStart = "monday";

/** Catalog folder, relative to the analyzed repository's root, unless configured otherwise. */
export const defaultCatalogDirName = ".repo-dive";

/**
 * Default port for the dashboard server. 2141 spells "DIVE" in Scrabble tile
 * values (D=2, I=1, V=4, E=1) — a nod to the project name. It sits in the
 * registered range and below the OS ephemeral range (Linux 32768+, macOS
 * 49152+), so it won't randomly clash with outbound-connection source ports,
 * and IANA has no service assigned to it.
 */
export const defaultDashboardPort = 2141;

/** Automation bots — commits that don't reflect authored work. */
const botPattern = /\brenovate\b|\bdependabot\b|github-actions|\[bot\]/i;
/**
 * A trailing "bot" word in the display name — `Release bot`, `deploy-bot`.
 * Requires a space or hyphen before it so ordinary names that merely end in
 * those letters, like `Kate Talbot`, stay human.
 */
const botNameSuffixPattern = /[\s-]bot$/i;
/**
 * Names AI coding agents sign with, matched against the display name as whole
 * words so a human name that merely contains one stays human — `Sam Devine`
 * is not Devin, `Kai Haider` is not aider. `coderabbit` is anchored on
 * the left only because the agent signs as `coderabbitai`. Claude and Devin
 * are ordinary given names even as whole words, so those two only count with
 * the agent/model word agents append (`Claude Opus 4.5`, `Devin AI`).
 */
const aiNamePattern =
  /\bcopilot\b|\bcursor\b|\bchatgpt\b|\bcodex\b|\bopenai\b|\bgemini\b|\baider\b|\bcoderabbit|\bcodegen\b|\bsweep\b|\bwindsurf\b|\bclaude[\s.-]?(?:ai|code|opus|sonnet|haiku|fable|mythos|\d)\b|\bdevin[\s.-]?ai\b/i;
/**
 * Mailboxes agents commit under — always agent-specific addresses, never a
 * bare vendor domain: `alice@openai.com` is an employee, not an agent, which
 * is why product names are never matched against the email side.
 */
const aiEmailPattern =
  /(?:claude|noreply)@anthropic\.com|(?:chatgpt|codex|noreply)@openai\.com/i;

/** `"Name <email>"` → `"Name"`; identities without an email part are used as-is. */
const identityName = (identity: string): string =>
  identity.replace(/\s*<[^<>]*>\s*$/, "").trim();

/** Classifies a `"Name <email>"` identity when the config leaves `kind` unset. */
export const deriveContributorKind = (identity: string): ContributorKind => {
  const name = identityName(identity);
  return botPattern.test(identity) || botNameSuffixPattern.test(name)
    ? "bot"
    : aiNamePattern.test(name) || aiEmailPattern.test(identity)
      ? "ai"
      : "human";
};

/**
 * Tidies an auto-derived name for display. The kind badge (🤖 / ✨) already
 * marks bots and AI agents, so the `[bot]` suffix GitHub bakes into author names
 * is redundant double-labeling: `renovate[bot]` reads better as `Renovate`.
 * Strips a trailing `[bot]` and capitalizes the leading letter; leaves names
 * without the suffix (ordinary people, configured display names) untouched.
 */
export const normalizeContributorName = (name: string): string => {
  const stripped = name.replace(/\s*\[bot\]$/i, "");
  if (stripped === name || stripped === "") {
    return name;
  }
  return stripped.charAt(0).toUpperCase() + stripped.slice(1);
};

/** A contributor's canonical, display-ready identity after alias resolution. */
type ResolvedContributor = {
  /** Prettified canonical email — shown in the contributors table's email column. */
  readonly canonicalEmail: string;
  /**
   * What to call this contributor when no name has been observed for them:
   * `displayName` if set, else the canonical email's username. Charts prefer
   * the name spelled on the person's commits (see `nameOf` in indexing.ts) and
   * only fall back here — for someone git blame credits lines to whose commits
   * were never sampled, say.
   */
  readonly label: string;
  /** Explicit display-name override from the config, if any. */
  readonly displayName: string | undefined;
  /** Profile URL from the config, if any. */
  readonly url: string | undefined;
  /** Explicit or auto-derived contributor kind. */
  readonly kind: ContributorKind;
  /** Whether one of the config's alias groups lists this identity. */
  readonly aliased: boolean;
};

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

/** Internal per-group metadata keyed by every email (and handle) in the group. */
type AliasEntry = {
  readonly canonicalEmail: string;
  readonly displayName: string | undefined;
  readonly url: string | undefined;
  readonly kind: ContributorKind | undefined;
};

const bareResolveContributor = (
  aliases: ReadonlyMap<string, AliasEntry>,
  email: string,
  name: string | undefined,
): ResolvedContributor => {
  const entry =
    aliases.get(email.toLowerCase()) ??
    aliases.get(prettifyAuthorEmail(email).toLowerCase());
  const canonicalEmail = prettifyAuthorEmail(entry?.canonicalEmail ?? email);
  return {
    canonicalEmail,
    label:
      entry?.displayName ??
      normalizeContributorName(
        usernameFromEmail(canonicalEmail) ?? canonicalEmail,
      ),
    displayName: entry?.displayName,
    url: entry?.url,
    kind: entry?.kind ?? deriveContributorKind(`${name ?? ""} <${email}>`),
    aliased: entry !== undefined,
  };
};

const configError = (message: string): Error =>
  new Error(`Invalid repo-dive config: ${message}`);

/** Reads a property by (variable) key — avoids literal index-signature access. */
const prop = (record: Record<string, unknown>, key: string): unknown =>
  record[key];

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

const parseFilePurposes = (value: unknown): FilePurposes => {
  if (value !== undefined && !Predicate.isObject(value)) {
    throw configError("`filePurposes` must be an object.");
  }
  const skipBuiltInRules =
    value === undefined ? undefined : prop(value, "skipBuiltInRules");
  if (skipBuiltInRules !== undefined && typeof skipBuiltInRules !== "boolean") {
    throw configError("`filePurposes.skipBuiltInRules` must be a boolean.");
  }
  return createFilePurposes({
    skipBuiltInRules: skipBuiltInRules ?? false,
    rules: parseFilePurposeRules(
      value === undefined ? undefined : prop(value, "rules"),
    ),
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
 */
export const resolveConfig = (
  raw: unknown,
  repoRoot: string,
): ResolvedConfig => {
  if (!Predicate.isObject(raw)) {
    throw configError("the default export must be an object.");
  }
  const contributors = prop(raw, "contributors");
  if (contributors !== undefined && !Predicate.isObject(contributors)) {
    throw configError("`contributors` must be an object.");
  }
  const aliasMap = buildAliasMap(
    contributors === undefined ? undefined : prop(contributors, "aliases"),
  );
  const maxInCharts = parseMaxInCharts(
    contributors === undefined ? undefined : prop(contributors, "maxInCharts"),
  );
  const charts = prop(raw, "charts");
  if (charts !== undefined && !Predicate.isObject(charts)) {
    throw configError("`charts` must be an object.");
  }
  const weekStartsOn = parseWeekStartsOn(
    charts === undefined ? undefined : prop(charts, "weekStartsOn"),
  );
  const chartAnnotations = parseChartAnnotations(
    charts === undefined ? undefined : prop(charts, "annotations"),
  );
  const catalog = prop(raw, "catalog");
  if (catalog !== undefined && !Predicate.isObject(catalog)) {
    throw configError("`catalog` must be an object.");
  }
  const catalogPath = parseCatalogPath(
    catalog === undefined ? undefined : prop(catalog, "dir"),
    repoRoot,
  );

  return {
    // Wrapped (not a bare reference) to defer the cross-module lookup to call
    // time — `indexing.ts` and this module import each other.
    resolveContributor: (email, name) =>
      bareResolveContributor(aliasMap, email, name),
    maxInCharts,
    weekStartsOn,
    chartAnnotations,
    filePurposes: parseFilePurposes(prop(raw, "filePurposes")),
    catalogPath,
    catalogRelativePath: relativeCatalogPath(repoRoot, catalogPath),
    checkIgnoreFiles: parseCheckIgnoreFiles(
      catalog === undefined ? undefined : prop(catalog, "checkIgnoreFiles"),
    ),
  };
};

const firstExistingConfigPath = async (
  repoRoot: string,
): Promise<string | undefined> => {
  for (const fileName of configFileNames) {
    const candidate = path.join(repoRoot, fileName);
    try {
      await access(candidate);
      return candidate;
    } catch {
      // Try the next candidate.
    }
  }
  return undefined;
};

const isRepoDiveSpecifier = (specifier: string): boolean =>
  specifier === "repo-dive" || specifier.startsWith("repo-dive/");

/** `ERR_MODULE_NOT_FOUND` from `import`, `MODULE_NOT_FOUND` from `require`. */
const isModuleNotFoundError = (error: unknown): boolean =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  (error.code === "ERR_MODULE_NOT_FOUND" || error.code === "MODULE_NOT_FOUND");

let selfResolutionFallbackRegistered = false;

/**
 * Lets a config import `repo-dive/config` even when the analyzed repository
 * has no `node_modules` to resolve it from — a bare clone in CI, say. Node
 * resolves a bare specifier relative to the importing file, so the import
 * would otherwise die on a package it only needs for types: `defineConfig` is
 * an identity function.
 *
 * The hook lets Node try the repository's own resolution first, so a repo-dive
 * installed there still wins, and only when that fails re-resolves the
 * specifier as if this very module had imported it — against the running
 * installation's own `exports`. Anything but a `repo-dive` specifier, and any
 * other failure, passes through untouched. Registered once per process, and
 * only once a config file is actually about to be imported.
 */
const registerSelfResolutionFallback = (): void => {
  if (selfResolutionFallbackRegistered) {
    return;
  }
  // eslint-disable-next-line unicorn/no-top-level-assignment-in-function -- A module-level flag is the point: the hook must be registered once per process
  selfResolutionFallbackRegistered = true;
  registerHooks({
    resolve: (specifier, context, nextResolve) => {
      try {
        return nextResolve(specifier, context);
      } catch (error) {
        if (!isRepoDiveSpecifier(specifier) || !isModuleNotFoundError(error)) {
          throw error;
        }
        try {
          return nextResolve(specifier, {
            ...context,
            parentURL: import.meta.url,
          });
        } catch {
          // The original error names the repository's file, which is what the
          // user can act on; the retry's would blame repo-dive's own files.
          throw error;
        }
      }
    },
  });
};

/** `repo-dive.config.*` exists but could not be imported. */
class ConfigImportError extends Schema.TaggedError<ConfigImportError>()(
  "ConfigImportError",
  {
    configPath: Schema.String,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Failed to load ${path.basename(this.configPath)}: ${causeMessage(
      this.cause,
    )}`;
  }
}

/** `repo-dive.config.*` was imported but does not describe a valid config. */
class InvalidConfigError extends Schema.TaggedError<InvalidConfigError>()(
  "InvalidConfigError",
  {
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return causeMessage(this.cause);
  }
}

/**
 * Loads `repo-dive.config.*` from the analyzed repo root, if present.
 *
 * `.ts` config relies on Node's built-in type stripping (unflagged on Node
 * ≥ 22.18); on older runtimes, use a `.mjs`/`.js` config instead. A
 * `repo-dive/config` import the repository cannot resolve itself falls back to
 * this installation (see {@link registerSelfResolutionFallback}). Returns the
 * zero-config defaults when no file is found.
 */
export const loadConfig = Effect.fn("loadConfig")(function* (
  repoRoot: string,
): Effect.fn.Return<ResolvedConfig, ConfigImportError | InvalidConfigError> {
  const configPath = yield* Effect.promise(() =>
    firstExistingConfigPath(repoRoot),
  );
  if (configPath === undefined) {
    return resolveConfig({}, repoRoot);
  }

  yield* Effect.sync(registerSelfResolutionFallback);
  const raw = yield* Effect.tryPromise({
    try: async (): Promise<unknown> => {
      const module: unknown = await import(pathToFileURL(configPath).href);
      return Predicate.isObject(module) ? prop(module, "default") : undefined;
    },
    catch: (cause) => new ConfigImportError({ configPath, cause }),
  });

  if (raw === undefined) {
    return yield* new InvalidConfigError({
      cause: configError(
        `${path.basename(configPath)} must \`export default defineConfig(...)\`.`,
      ),
    });
  }

  return yield* Effect.try({
    try: () => resolveConfig(raw, repoRoot),
    catch: (cause) =>
      new InvalidConfigError({
        cause: cause instanceof Error ? cause : new Error(String(cause)),
      }),
  });
});
