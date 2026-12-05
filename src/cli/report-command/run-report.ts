import path from "node:path";

import { Console, Effect, FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { loadConfig } from "../shared/config.ts";
import {
  assetsUnavailableError,
  DashboardUnavailableError,
  openInBrowser,
  resolveAssetsDir,
} from "../shared/dashboard-server.ts";
import type { DashboardUi } from "../shared/dashboard-ui-flag.ts";
import { pathExists } from "../shared/path-exists.ts";
import { resolveRepoRoot } from "../shared/scan.ts";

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
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const { catalogPath } = yield* loadConfig(repoRoot);
  const dataPath = path.join(catalogPath, "index", "dashboard.json");
  const fs = yield* FileSystem.FileSystem;
  if (!(yield* pathExists(dataPath))) {
    return yield* new DashboardUnavailableError({
      reason: `No dashboard data at ${dataPath} — run \`repo-dive scan\` and \`repo-dive index\` first.`,
    });
  }

  const assetsDir = yield* resolveAssetsDir(ui);
  if (assetsDir === undefined) {
    return yield* assetsUnavailableError(ui);
  }

  const [indexHtml, dataJson] = yield* Effect.all(
    [
      fs.readFileString(path.join(assetsDir, "index.html")),
      fs.readFileString(dataPath),
    ],
    { concurrency: "unbounded" },
  );

  // "</script>" inside the JSON payload would terminate the inline tag.
  const safeData = dataJson.replaceAll("</", String.raw`<\/`);
  const dataTag = `<script>window.__REPO_DIVE_DATA__ = ${safeData};</script>`;

  let html = indexHtml;

  const styleMatches = html
    .matchAll(/<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g)
    .toArray();
  for (const match of styleMatches) {
    const css = yield* fs.readFileString(path.join(assetsDir, match[1] ?? ""));
    html = html.replace(match[0], () => `<style>${css}</style>`);
  }

  const scriptMatches = html
    .matchAll(/<script type="module"[^>]*src="([^"]+)"[^>]*><\/script>/g)
    .toArray();
  for (const match of scriptMatches) {
    const js = yield* fs.readFileString(path.join(assetsDir, match[1] ?? ""));
    const safeJs = js.replaceAll("</script", String.raw`<\/script`);
    // A replacer function keeps "$"-sequences in the bundle literal.
    html = html.replace(
      match[0],
      () => `${dataTag}<script type="module">${safeJs}</script>`,
    );
  }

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
