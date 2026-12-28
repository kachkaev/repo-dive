import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { stripVTControlCharacters } from "node:util";

import { NodeServices } from "@effect/platform-node";
import { expect, it, test } from "@effect/vitest";
import { Effect, Predicate } from "effect";
import { TestConsole, TestTerminal } from "effect/testing";

import {
  getBlobCache,
  listBlobCacheNamespaces,
  pruneBlobCacheNamespaces,
} from "../shared/blob-cache.ts";
import { openCatalog, writeCollectorOutput } from "../shared/catalog.ts";
import { builtInCollectors, collectorCacheKey } from "../shared/collectors.ts";
import { loadConfig } from "../shared/config.ts";
import { runGc } from "./run-gc.ts";

const commitEnvironment = {
  GIT_AUTHOR_DATE: "2026-01-02T03:04:05Z",
  GIT_COMMITTER_DATE: "2026-01-02T03:04:05Z",
  GIT_AUTHOR_NAME: "Test Author",
  GIT_AUTHOR_EMAIL: "author@example.com",
  GIT_COMMITTER_NAME: "Test Author",
  GIT_COMMITTER_EMAIL: "author@example.com",
};

function runGit(cwd: string, ...args: readonly string[]) {
  const result = spawnSync("git", args, {
    cwd,
    encoding: "utf8",
    env: { ...process.env, ...commitEnvironment },
  });
  expect(result.status, result.stderr).toBe(0);
  return result.stdout;
}

function collectorNamed(name: string) {
  const collector = builtInCollectors.find(
    (candidate) => candidate.name === name,
  );
  if (!collector) {
    throw new Error(`No such collector: ${name}`);
  }
  return collector;
}

/**
 * A repository whose history has a side branch merged back into main, so that
 * one commit is reachable from HEAD yet off its first-parent chain.
 */
function createMergeFixtureRepo() {
  const repoPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-gc-"));
  runGit(repoPath, "init", "-b", "main");

  writeFileSync(path.join(repoPath, "hello.txt"), "hello\n");
  runGit(repoPath, "add", ".");
  runGit(repoPath, "commit", "-m", "Add hello");
  const baseSha = runGit(repoPath, "rev-parse", "HEAD").trim();

  runGit(repoPath, "checkout", "-b", "side");
  writeFileSync(path.join(repoPath, "side.txt"), "side\n");
  runGit(repoPath, "add", ".");
  runGit(repoPath, "commit", "-m", "Add side");
  const sideSha = runGit(repoPath, "rev-parse", "HEAD").trim();

  runGit(repoPath, "checkout", "main");
  runGit(repoPath, "merge", "--no-ff", "-m", "Merge side", "side");
  const mergeSha = runGit(repoPath, "rev-parse", "HEAD").trim();

  return { repoPath, baseSha, sideSha, mergeSha };
}

/** Writes a realistic catalog output, sidecar included, for one (commit, collector). */
const seedOutput = Effect.fn("seedOutput")(function* (
  repoRoot: string,
  sha: string,
  collectorName: string,
  cacheKey?: string,
) {
  const collector = collectorNamed(collectorName);
  const config = yield* loadConfig(repoRoot);
  const catalog = yield* openCatalog({
    repoRoot,
    catalogPath: config.catalogPath,
  });
  yield* writeCollectorOutput({
    catalog,
    sha,
    collector,
    cacheKey: cacheKey ?? collectorCacheKey(collector, config),
    output: {},
    durationMs: 1,
  });
});

function outputPath(repoRoot: string, sha: string, collectorName: string) {
  return path.join(
    repoRoot,
    ".repo-dive",
    "commits",
    sha,
    collectorName,
    "output.json",
  );
}

it.effect(
  "gc --off-mainline reclaims snapshots off the first-parent chain only",
  () => {
    const { repoPath, baseSha, sideSha, mergeSha } = createMergeFixtureRepo();

    return Effect.gen(function* () {
      for (const sha of [baseSha, sideSha, mergeSha]) {
        // file-types is a tree collector, commit-meta a log one.
        yield* seedOutput(repoPath, sha, "file-types");
        yield* seedOutput(repoPath, sha, "commit-meta");
      }

      yield* runGc({ repoPath, offMainline: true, dryRun: true, yes: true });
      expect(
        existsSync(outputPath(repoPath, sideSha, "file-types")),
        "--dry-run must leave the catalog alone",
      ).toBe(true);

      yield* runGc({ repoPath, offMainline: true, yes: true });

      expect(
        existsSync(outputPath(repoPath, sideSha, "file-types")),
        "the side branch's tree snapshot is off the mainline",
      ).toBe(false);
      expect(
        existsSync(outputPath(repoPath, sideSha, "commit-meta")),
        "a commit's own metadata is valid wherever the commit sits",
      ).toBe(true);
      for (const sha of [baseSha, mergeSha]) {
        expect(
          existsSync(outputPath(repoPath, sha, "file-types")),
          "mainline snapshots stay",
        ).toBe(true);
      }
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(repoPath, { force: true, recursive: true });
        }),
      ),
      Effect.provide(NodeServices.layer),
    );
  },
);

it.effect("gc --unreachable leaves off-mainline snapshots alone", () => {
  const { repoPath, sideSha } = createMergeFixtureRepo();

  return Effect.gen(function* () {
    yield* seedOutput(repoPath, sideSha, "file-types");

    yield* runGc({ repoPath, unreachable: true, yes: true });

    expect(
      existsSync(outputPath(repoPath, sideSha, "file-types")),
      "the side commit is still reachable from HEAD",
    ).toBe(true);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { force: true, recursive: true });
      }),
    ),
    Effect.provide(NodeServices.layer),
  );
});

it.effect(
  "gc --stale drops blob-cache namespaces no collector can look up",
  () => {
    const { repoPath } = createMergeFixtureRepo();

    return Effect.gen(function* () {
      const collector = collectorNamed("directives");
      const config = yield* loadConfig(repoPath);
      const { catalogPath } = config;
      const liveCacheKey = collectorCacheKey(collector, config);
      const cache = getBlobCache(catalogPath);
      const entries = new Map([["0".repeat(40), "[]"]]);

      cache.setMany(collector.name, liveCacheKey, entries);
      // An earlier version of the same collector, and one that no longer exists.
      cache.setMany(collector.name, "000000000000", entries);
      cache.setMany("retired-collector", liveCacheKey, entries);

      expect(listBlobCacheNamespaces(catalogPath)).toHaveLength(3);

      yield* runGc({ repoPath, stale: true, dryRun: true, yes: true });
      expect(
        listBlobCacheNamespaces(catalogPath),
        "--dry-run must leave the cache alone",
      ).toHaveLength(3);

      yield* runGc({ repoPath, stale: true, yes: true });

      expect(listBlobCacheNamespaces(catalogPath)).toEqual([
        { collector: collector.name, cacheKey: liveCacheKey, entryCount: 1 },
      ]);
    }).pipe(
      Effect.ensuring(
        Effect.sync(() => {
          rmSync(repoPath, { force: true, recursive: true });
        }),
      ),
      Effect.provide(NodeServices.layer),
    );
  },
);

/**
 * A catalog with something for every way of choosing what to remove, one
 * output of which qualifies twice: the side branch's `file-types` is both off
 * the mainline and stale.
 */
const seedMixedCatalog = Effect.fn("seedMixedCatalog")(function* () {
  const { repoPath, baseSha, sideSha, mergeSha } = createMergeFixtureRepo();
  const goneSha = "f".repeat(40);
  const oldCacheKey = "000000000000";

  yield* seedOutput(repoPath, baseSha, "commit-meta");
  yield* seedOutput(repoPath, baseSha, "file-types");
  yield* seedOutput(repoPath, sideSha, "commit-meta");
  yield* seedOutput(repoPath, sideSha, "file-types", oldCacheKey);
  yield* seedOutput(repoPath, mergeSha, "commit-meta", oldCacheKey);
  yield* seedOutput(repoPath, goneSha, "file-types");

  const { catalogPath } = yield* loadConfig(repoPath);
  mkdirSync(path.join(catalogPath, "commits", baseSha, "retired"));
  getBlobCache(catalogPath).setMany(
    "directives",
    oldCacheKey,
    new Map([["0".repeat(40), "[]"]]),
  );

  const commitNames = new Map([
    [baseSha, "base"],
    [sideSha, "side"],
    [mergeSha, "merge"],
    [goneSha, "gone"],
  ]);
  /** What the catalog holds: `commit/collector` paths, then blob-cache collectors. */
  const listCatalog = () => [
    ...readdirSync(path.join(catalogPath, "commits"))
      .flatMap((sha) => {
        const commitName = commitNames.get(sha) ?? sha;
        const names = readdirSync(path.join(catalogPath, "commits", sha));
        return names.length === 0
          ? [`${commitName}/`]
          : names.map((name) => `${commitName}/${name}`);
      })
      .toSorted(),
    ...listBlobCacheNamespaces(catalogPath).map(
      ({ collector }) => `cache:${collector}`,
    ),
  ];
  return { repoPath, listCatalog };
});

const mixedCatalog = [
  "base/commit-meta",
  "base/file-types",
  "base/retired",
  "gone/file-types",
  "merge/commit-meta",
  "side/commit-meta",
  "side/file-types",
  "cache:directives",
];

const mixedCatalogWithout = (...removed: readonly string[]) => {
  expect(mixedCatalog).toEqual(expect.arrayContaining([...removed]));
  return mixedCatalog.filter((entry) => !removed.includes(entry));
};

/** Runs gc over the mixed catalog, typing `keys` into whatever it prompts for. */
const runGcOnMixedCatalog = Effect.fnUntraced(
  function* (
    options: Omit<Parameters<typeof runGc>[0], "repoPath">,
    keys: readonly string[] = [],
  ) {
    const { repoPath, listCatalog } = yield* Effect.acquireRelease(
      seedMixedCatalog(),
      (catalog) =>
        Effect.sync(() => {
          rmSync(catalog.repoPath, { force: true, recursive: true });
        }),
    );
    expect(listCatalog()).toEqual(mixedCatalog);

    for (const key of keys) {
      yield* TestTerminal.inputKey(key);
    }
    const quit = yield* runGc({ repoPath, ...options }).pipe(
      Effect.as(false),
      Effect.catchIf(
        (error) => Predicate.isTagged(error, "QuitError"),
        () => Effect.succeed(true),
      ),
    );

    return {
      quit,
      catalog: listCatalog(),
      logLines: yield* TestConsole.logLines,
      prompts: stripVTControlCharacters(
        (yield* TestTerminal.output).join("\n"),
      ),
    };
  },
  Effect.scoped,
  // Local, so that a test running gc twice reads each run's output apart.
  Effect.provide([TestTerminal.layer({ columns: 200 }), TestConsole.layer], {
    local: true,
  }),
  Effect.provide(NodeServices.layer),
);

const refreshHint = "Run `repo-dive index` to refresh rollups.";

/** Keys that tick the given choices (0-based, top to bottom) and submit. */
const pickChoices = (...indices: readonly number[]) => {
  // The cursor starts on "Select All", with "Inverse Selection" after it.
  const metaChoiceCount = 2;
  let cursor = 0;
  return [
    ...indices.flatMap((index) => {
      const steps = index + metaChoiceCount - cursor;
      cursor += steps;
      return [...Array.from({ length: steps }, () => "down"), "space"];
    }),
    "enter",
  ];
};

const selections = [
  {
    name: "unreachable commits",
    flags: { unreachable: true },
    choices: [0],
    summary: "Removing 1 unreachable commit folders",
    outcome: "",
    removed: ["gone/file-types"],
  },
  {
    name: "off-mainline snapshots",
    flags: { offMainline: true },
    choices: [1],
    summary: "Removing 1 off-mainline snapshot outputs",
    outcome: "",
    removed: ["side/file-types"],
  },
  {
    name: "stale outputs and cache entries",
    flags: { stale: true },
    choices: [2],
    summary: "Removing 3 stale collector outputs, 1 stale blob-cache entries",
    outcome: " Pruned 1 empty commit folders.",
    removed: [
      "base/retired",
      "merge/commit-meta",
      "side/file-types",
      "cache:directives",
    ],
  },
  {
    name: "whole collectors",
    flags: { collectorNames: "commit-meta, retired," },
    choices: [3, 5],
    summary:
      'Removing 3 outputs of collector "commit-meta", 1 outputs of collector "retired"',
    outcome: " Pruned 1 empty commit folders.",
    removed: [
      "base/commit-meta",
      "base/retired",
      "merge/commit-meta",
      "side/commit-meta",
    ],
  },
  {
    // The count leaves out the unreachable commit's output, yet it goes too.
    name: "a collector with outputs under unreachable commits",
    flags: { collectorNames: "file-types" },
    choices: [4],
    summary: 'Removing 2 outputs of collector "file-types"',
    outcome: " Pruned 1 empty commit folders.",
    removed: ["base/file-types", "gone/file-types", "side/file-types"],
  },
  {
    name: "everything at once",
    flags: {
      unreachable: true,
      offMainline: true,
      stale: true,
      collectorNames: "commit-meta,file-types,retired",
    },
    choices: [0, 1, 2, 3, 4, 5],
    summary:
      "Removing 1 unreachable commit folders, 1 off-mainline snapshot outputs, 3 stale collector outputs, 1 stale blob-cache entries, " +
      '3 outputs of collector "commit-meta", 2 outputs of collector "file-types", 1 outputs of collector "retired"',
    outcome: " Pruned 3 empty commit folders.",
    removed: mixedCatalog,
  },
];

it.effect.each(selections)(
  "gc removes $name, picked by flags",
  ({ flags, summary, outcome, removed }) =>
    Effect.gen(function* () {
      const dryRun = yield* runGcOnMixedCatalog({ ...flags, dryRun: true });
      expect(dryRun.catalog).toEqual(mixedCatalog);
      expect(dryRun.logLines).toEqual([`[dry-run] ${summary}.`]);

      const run = yield* runGcOnMixedCatalog({ ...flags, yes: true });
      expect(run.catalog).toEqual(mixedCatalogWithout(...removed));
      expect(run.logLines).toEqual([`${summary}.${outcome} ${refreshHint}`]);
      expect(run.prompts).toBe("");
    }),
);

it.effect.each(selections)(
  "gc removes $name, picked at the prompt",
  ({ choices, summary, outcome, removed }) =>
    Effect.gen(function* () {
      const run = yield* runGcOnMixedCatalog({}, [
        ...pickChoices(...choices),
        "y",
      ]);
      expect(run.prompts).toContain(`${summary}?`);
      expect(run.catalog).toEqual(mixedCatalogWithout(...removed));
      expect(run.logLines).toEqual([`${summary}.${outcome} ${refreshHint}`]);
    }),
);

it.effect("gc --dry-run still prompts for a choice, but removes nothing", () =>
  Effect.gen(function* () {
    const { catalog, logLines } = yield* runGcOnMixedCatalog(
      { dryRun: true },
      pickChoices(0),
    );
    expect(logLines).toEqual([
      "[dry-run] Removing 1 unreachable commit folders.",
    ]);
    expect(catalog).toEqual(mixedCatalog);
  }),
);

it.effect("gc offers what the catalog has, in a fixed order", () =>
  Effect.gen(function* () {
    const { catalog, logLines, prompts } = yield* runGcOnMixedCatalog({}, [
      "enter",
    ]);
    expect(prompts).toContain("What should be removed from the catalog?");
    const titles = [
      "Data for 1 commits no longer reachable from HEAD",
      "1 snapshot outputs taken off HEAD's first-parent chain (left out of the cube)",
      "Stale 3 collector outputs and 1 blob-cache entries (old versions or removed collectors)",
      'All 3 outputs of collector "commit-meta"',
      'All 2 outputs of collector "file-types"',
      'All 1 outputs of collector "retired"',
    ];
    const positions = titles.map((title) => prompts.indexOf(title));
    expect(positions).not.toContain(-1);
    expect(positions).toEqual(
      positions.toSorted((left, right) => left - right),
    );
    expect(logLines).toEqual(["Nothing selected — catalog left untouched."]);
    expect(catalog).toEqual(mixedCatalog);
  }),
);

it.effect("gc leaves the catalog alone unless the removal is confirmed", () =>
  Effect.gen(function* () {
    const { catalog, logLines } = yield* runGcOnMixedCatalog(
      { unreachable: true, stale: true },
      ["n"],
    );
    expect(logLines).toEqual(["Aborted — catalog left untouched."]);
    expect(catalog).toEqual(mixedCatalog);
  }),
);

it.effect.each([
  { prompt: "choice", options: {} },
  { prompt: "confirmation", options: { unreachable: true, stale: true } },
])("gc leaves the catalog alone when quit at the $prompt", ({ options }) =>
  Effect.gen(function* () {
    // Input that ends without an answer quits the prompt, as Ctrl+C does.
    const { quit, catalog, logLines } = yield* runGcOnMixedCatalog(options);
    expect(quit).toBe(true);
    expect(logLines).toEqual([]);
    expect(catalog).toEqual(mixedCatalog);
  }),
);

it.effect("gc says how much smaller the blob cache got", () => {
  const { repoPath } = createMergeFixtureRepo();
  return Effect.gen(function* () {
    const { catalogPath } = yield* loadConfig(repoPath);
    getBlobCache(catalogPath).setMany(
      "retired-collector",
      "000000000000",
      new Map(
        Array.from({ length: 2000 }, (_, index) => [
          String(index).padStart(40, "0"),
          "x".repeat(200),
        ]),
      ),
    );
    yield* runGc({ repoPath, stale: true, yes: true });
    expect(yield* TestConsole.logLines).toEqual([
      expect.stringMatching(
        /^Removing 2000 stale blob-cache entries\. Blob cache shrank by \d+\.\d KB\. Run `repo-dive index` to refresh rollups\.$/,
      ),
    ]);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { force: true, recursive: true });
      }),
    ),
    Effect.provide([NodeServices.layer, TestConsole.layer]),
  );
});

it.effect("gc removes nothing for collectors the catalog does not have", () =>
  Effect.gen(function* () {
    // The names become paths, so one that climbs out must not get that far.
    const { catalog, logLines } = yield* runGcOnMixedCatalog({
      collectorNames: "languages,..",
      yes: true,
    });
    expect(logLines).toEqual([
      'Collector "languages" has no outputs in the catalog.',
      'Collector ".." has no outputs in the catalog.',
      "Nothing to garbage-collect.",
    ]);
    expect(catalog).toEqual(mixedCatalog);
  }),
);

it.effect("gc has nothing to offer on an empty catalog", () => {
  const { repoPath } = createMergeFixtureRepo();
  return Effect.gen(function* () {
    yield* runGc({ repoPath });
    yield* runGc({ repoPath, stale: true });
    expect(yield* TestConsole.logLines).toEqual([
      "Catalog is clean — nothing to garbage-collect.",
      "Nothing to garbage-collect.",
    ]);
  }).pipe(
    Effect.ensuring(
      Effect.sync(() => {
        rmSync(repoPath, { force: true, recursive: true });
      }),
    ),
    Effect.provide([NodeServices.layer, TestConsole.layer]),
  );
});

test("pruneBlobCacheNamespaces compacts the file it prunes", () => {
  const catalogPath = mkdtempSync(path.join(os.tmpdir(), "repo-dive-cache-"));

  try {
    const cache = getBlobCache(catalogPath);
    const bulk = new Map(
      Array.from({ length: 2000 }, (_, index) => [
        String(index).padStart(40, "0"),
        JSON.stringify({
          rules: Array.from({ length: 10 }, () => "no-shadow"),
        }),
      ]),
    );
    cache.setMany("directives", "deadbeef0000", bulk);
    cache.setMany(
      "directives",
      "cafebabe1111",
      new Map([["a".repeat(40), "[]"]]),
    );

    const bytesReclaimed = pruneBlobCacheNamespaces(catalogPath, [
      { collector: "directives", cacheKey: "deadbeef0000" },
    ]);

    expect(
      bytesReclaimed,
      "VACUUM should hand back the freed pages",
    ).toBeGreaterThan(0);
    expect(listBlobCacheNamespaces(catalogPath)).toEqual([
      { collector: "directives", cacheKey: "cafebabe1111", entryCount: 1 },
    ]);
  } finally {
    rmSync(catalogPath, { force: true, recursive: true });
  }
});
