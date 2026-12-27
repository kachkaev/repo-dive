import path from "node:path";

import { Console, DateTime, Effect, FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { loadConfig } from "./config.ts";
import { resolveRepoRoot } from "./git.ts";
import { listCommits } from "./git-history.ts";
import { warnAboutIgnoreFiles } from "./ignore-files.ts";
import { buildDashboardData } from "./indexing/build-dashboard-data.ts";
import { readCatalog, type SkippedOutputs } from "./indexing/read-catalog.ts";
import { remapIdentities } from "./indexing/read-mailmap.ts";
import { readRemoteUrl } from "./indexing/remote.ts";
import { writeCube } from "./indexing/write-cube.ts";
import { listLineages } from "./lineages.ts";

const describeSkipped = ({
  unknownCollectorDirs,
  offMainlineSnapshots,
  incompleteOutputs,
}: SkippedOutputs): string[] => [
  ...(unknownCollectorDirs > 0
    ? [
        `Skipped ${unknownCollectorDirs} outputs from unknown collectors (see \`gc --stale\`).`,
      ]
    : []),
  ...(offMainlineSnapshots > 0
    ? [`Skipped ${offMainlineSnapshots} tree snapshots taken off the lineages.`]
    : []),
  ...(incompleteOutputs > 0
    ? [
        `Skipped ${incompleteOutputs} incomplete outputs left by an interrupted scan.`,
      ]
    : []),
];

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
  const gitCommits = yield* listCommits(repoRoot);
  const lineages = yield* listLineages(repoRoot);
  const remoteUrl = yield* readRemoteUrl(repoRoot);

  const catalog = yield* readCatalog({ config, gitCommits, lineages });
  const commits = yield* remapIdentities(repoRoot, catalog.commits);

  const fs = yield* FileSystem.FileSystem;
  const indexDir = path.join(config.catalogPath, "index");
  yield* fs.makeDirectory(indexDir, { recursive: true });

  const dbPath = path.join(indexDir, "metrics.sqlite");
  yield* fs.remove(dbPath, { force: true });
  const factCount = yield* Effect.try(() => writeCube(dbPath, commits));

  const dashboardData = buildDashboardData({
    repoRoot,
    config,
    commits,
    remoteUrl,
    generatedAt: DateTime.formatIso(yield* DateTime.now),
  });
  const dashboardPath = path.join(indexDir, "dashboard.json");
  yield* fs.writeFileString(dashboardPath, JSON.stringify(dashboardData));

  yield* Console.log(
    [
      `Indexed ${commits.length} commits into ${factCount} facts.`,
      `Cube: ${dbPath}`,
      `Dashboard data: ${dashboardPath}`,
      ...describeSkipped(catalog.skipped),
    ].join("\n"),
  );

  yield* warnAboutIgnoreFiles({ repoRoot, config });
});
