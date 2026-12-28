import path from "node:path";
import { fileURLToPath } from "node:url";

import { Effect, type FileSystem, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { loadConfig } from "./config.ts";
import type { DashboardUi } from "./dashboard-ui-flag.ts";
import { resolveRepoRoot } from "./git.ts";
import { pathExists } from "./path-exists.ts";

class DashboardUnavailableError extends Schema.TaggedError<DashboardUnavailableError>()(
  "DashboardUnavailableError",
  {
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

/** The build of each dashboard implementation, as a folder of dist/. */
const assetsDirNames: Record<DashboardUi, string> = {
  effect: "dashboard",
  react: "dashboard-react",
};

/**
 * Where the build of `ui` lives: next to the bundled CLI (dist/cli.js +
 * dist/dashboard/ or dist/dashboard-react/), or, when the CLI runs from source
 * (src/cli/shared/…), in the repo's dist/. Undefined until built.
 */
const resolveAssetsDir = Effect.fnUntraced(function* (
  ui: DashboardUi,
): Effect.fn.Return<string | undefined, never, FileSystem.FileSystem> {
  const dirName = assetsDirNames[ui];
  // The folder name is joined outside `new URL(…, import.meta.url)` on
  // purpose: Vite rewrites a template literal there into a glob over the
  // folder and embeds every match in dist/cli.js, the previous build of
  // dist/cli.js included.
  const candidates = [
    path.join(path.dirname(fileURLToPath(import.meta.url)), dirName),
    path.join(
      fileURLToPath(
        new URL(/* @vite-ignore */ "../../../dist", import.meta.url),
      ),
      dirName,
    ),
  ];
  for (const candidate of candidates) {
    if (yield* pathExists(path.join(candidate, "index.html"))) {
      return candidate;
    }
  }
  return undefined;
});

/**
 * Finds what showing a repository's dashboard takes: the data `index` wrote and
 * the build of `ui`. Fails with what to run when either is missing.
 */
export const resolveDashboardInputs = Effect.fn("resolveDashboardInputs")(
  function* ({
    repoPath,
    ui,
  }: {
    readonly repoPath: string;
    readonly ui: DashboardUi;
  }): Effect.fn.Return<
    {
      readonly repoRoot: string;
      readonly catalogPath: string;
      readonly dataPath: string;
      readonly assetsDir: string;
    },
    Error,
    ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
  > {
    const repoRoot = yield* resolveRepoRoot(repoPath);
    const { catalogPath } = yield* loadConfig(repoRoot);
    const dataPath = path.join(catalogPath, "index", "dashboard.json");
    if (!(yield* pathExists(dataPath))) {
      return yield* new DashboardUnavailableError({
        reason: `No dashboard data at ${dataPath} — run \`repo-dive scan\` and \`repo-dive index\` first.`,
      });
    }

    const assetsDir = yield* resolveAssetsDir(ui);
    if (assetsDir === undefined) {
      return yield* new DashboardUnavailableError({
        reason: `Dashboard assets not found — run \`pnpm build\` first (dist/${assetsDirNames[ui]} is missing).`,
      });
    }

    return { repoRoot, catalogPath, dataPath, assetsDir };
  },
);
