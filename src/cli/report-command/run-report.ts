import path from "node:path";

import { Console, Effect, FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { openInBrowser } from "../shared/dashboard-server.ts";
import type { DashboardUi } from "../shared/dashboard-ui-flag.ts";
import { resolveDashboardInputs } from "../shared/resolve-dashboard-inputs.ts";
import { inlineDashboardHtml } from "./run-report/inline-dashboard-html.ts";

/**
 * Builds a single self-contained report.html: the dashboard bundle with CSS,
 * JS and the repository's dashboard.json inlined — shareable without running
 * anything.
 */
export const runReport = Effect.fn("runReport")(function* ({
  repoPath,
  outPath,
  open,
  ui,
}: {
  readonly repoPath: string;
  readonly outPath?: string | undefined;
  readonly open: boolean;
  readonly ui: DashboardUi;
}): Effect.fn.Return<
  void,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const { catalogPath, dataPath, assetsDir } = yield* resolveDashboardInputs({
    repoPath,
    ui,
  });
  const fs = yield* FileSystem.FileSystem;

  const [indexHtml, dataJson] = yield* Effect.all(
    [
      fs.readFileString(path.join(assetsDir, "index.html")),
      fs.readFileString(dataPath),
    ],
    { concurrency: "unbounded" },
  );

  const html = yield* inlineDashboardHtml({ assetsDir, indexHtml, dataJson });

  const resolvedOutPath =
    outPath ?? path.join(catalogPath, "index", "report.html");
  yield* fs.writeFileString(resolvedOutPath, html);

  yield* Console.log(
    `Report written to ${resolvedOutPath} (${Math.round(html.length / 1024)} kB, self-contained).`,
  );

  if (open) {
    yield* openInBrowser(resolvedOutPath);
  }
});
