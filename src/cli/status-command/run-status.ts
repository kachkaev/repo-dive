import path from "node:path";

import { Console, Effect, type FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import {
  findLegacyCatalog,
  isCollected,
  legacyCatalogHint,
} from "../shared/catalog.ts";
import { builtInCollectors, collectorCacheKey } from "../shared/collectors.ts";
import { commitsToCover } from "../shared/commits-to-cover.ts";
import { loadConfig } from "../shared/config.ts";
import { resolveRepoRoot } from "../shared/git.ts";
import { listCommits } from "../shared/git-history.ts";
import { warnAboutIgnoreFiles } from "../shared/ignore-files.ts";
import { listLineages } from "../shared/lineages.ts";
import { pathExists } from "../shared/path-exists.ts";
import { samplingLabel } from "../shared/sampling.ts";

export const runStatus = Effect.fn("runStatus")(function* ({
  repoPath,
}: {
  readonly repoPath: string;
}): Effect.fn.Return<
  void,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const commits = yield* listCommits(repoRoot);
  const lineages = yield* listLineages(repoRoot);
  const config = yield* loadConfig(repoRoot);
  const catalogPath = config.catalogPath;

  if (!(yield* pathExists(path.join(catalogPath, "catalog.json")))) {
    const legacyRootPath = yield* findLegacyCatalog(repoRoot);
    yield* Console.log(
      [
        `Repository: ${repoRoot}`,
        `Commits: ${commits.length}`,
        legacyRootPath === undefined
          ? `No catalog found at ${catalogPath} — run \`repo-dive scan\` first.`
          : legacyCatalogHint(legacyRootPath),
      ].join("\n"),
    );
    return;
  }

  const catalog = { repoRoot, rootPath: catalogPath };
  const lines = [
    `Repository: ${repoRoot}`,
    `Commits: ${commits.length}`,
    `Catalog: ${catalogPath}`,
  ];

  for (const collector of builtInCollectors) {
    // Count against what the collector is actually meant to cover: a monthly
    // collector on a busy repo is complete at a handful of commits, and
    // reporting it as `1/45` reads as barely started.
    const targetShas = commitsToCover({
      collector,
      lineages,
      commits,
      policy: collector.defaultSampling,
    });
    const cacheKey = collectorCacheKey(collector, config);
    const flags = yield* Effect.forEach(
      [...targetShas],
      (sha) =>
        Effect.all({
          collected: isCollected(catalog, sha, collector, cacheKey, undefined),
          confirmed: isCollected(
            catalog,
            sha,
            collector,
            cacheKey,
            config.filePurposes.rulesKey,
          ),
        }),
      { concurrency: 16 },
    );
    const collected = flags.filter((flag) => flag.collected).length;
    // Their outputs stand unless the new rules changed which files are source,
    // which takes `scan` listing the commit's tree to tell.
    const unconfirmed = flags.filter(
      (flag) => flag.collected && !flag.confirmed,
    ).length;
    lines.push(
      `  ${collector.name}: ${collected}/${targetShas.size} commits collected` +
        (collector.defaultSampling === "all"
          ? ""
          : ` (${samplingLabel(collector.defaultSampling)} sample of ${commits.length})`) +
        (unconfirmed === 0
          ? ""
          : `, ${unconfirmed} to re-check against the edited file purpose rules on the next scan`),
    );
  }

  yield* Console.log(lines.join("\n"));
  yield* warnAboutIgnoreFiles({ repoRoot, config });
});
