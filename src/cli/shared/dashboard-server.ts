import { createServer } from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { NodeHttpPlatform, NodeHttpServer } from "@effect/platform-node";
import {
  Console,
  Effect,
  type FileSystem,
  Layer,
  type Path,
  type PlatformError,
  Schema,
  type Scope,
} from "effect";
import { HttpRouter, HttpServerResponse, HttpStaticServer } from "effect/http";
import { ChildProcess, type ChildProcessSpawner } from "effect/process";

import { causeMessage } from "./cause-message.ts";
import { loadConfig } from "./config.ts";
import type { DashboardUi } from "./dashboard-ui-flag.ts";
import { pathExists } from "./path-exists.ts";
import { resolveRepoRoot } from "./scan.ts";

export class DashboardUnavailableError extends Schema.TaggedError<DashboardUnavailableError>()(
  "DashboardUnavailableError",
  {
    reason: Schema.String,
  },
) {
  override get message(): string {
    return this.reason;
  }
}

class ServerListenError extends Schema.TaggedError<ServerListenError>()(
  "ServerListenError",
  {
    port: Schema.Int,
    cause: Schema.Defect(),
  },
) {
  override get message(): string {
    return `Unable to listen on port ${this.port}: ${causeMessage(this.cause)}`;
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
export const resolveAssetsDir = Effect.fnUntraced(function* (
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

export const assetsUnavailableError = (
  ui: DashboardUi,
): DashboardUnavailableError =>
  new DashboardUnavailableError({
    reason: `Dashboard assets not found — run \`pnpm build\` first (dist/${assetsDirNames[ui]} is missing).`,
  });

export const openInBrowser = Effect.fn("openInBrowser")(
  function* (
    url: string,
  ): Effect.fn.Return<
    void,
    PlatformError.PlatformError,
    ChildProcessSpawner.ChildProcessSpawner | Scope.Scope
  > {
    const command =
      process.platform === "darwin"
        ? "open"
        : process.platform === "win32"
          ? "start"
          : "xdg-open";
    const handle = yield* ChildProcess.make(command, [url], {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    });
    yield* handle.exitCode;
  },
  Effect.scoped,
  Effect.ignore(),
);

export const runDashboard = Effect.fn("runDashboard")(function* ({
  repoPath,
  port,
  open,
  ui,
}: {
  readonly repoPath: string;
  readonly port: number;
  readonly open: boolean;
  readonly ui: DashboardUi;
}): Effect.fn.Return<
  void,
  Error,
  | ChildProcessSpawner.ChildProcessSpawner
  | FileSystem.FileSystem
  | Path.Path
  | Scope.Scope
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const config = yield* loadConfig(repoRoot);
  const dataPath = path.join(config.catalogPath, "index", "dashboard.json");
  if (!(yield* pathExists(dataPath))) {
    return yield* new DashboardUnavailableError({
      reason: `No dashboard data at ${dataPath} — run \`repo-dive scan\` and \`repo-dive index\` first.`,
    });
  }

  const assetsDir = yield* resolveAssetsDir(ui);
  if (assetsDir === undefined) {
    return yield* assetsUnavailableError(ui);
  }

  const routes = Layer.mergeAll(
    // Read on every request, so a re-index shows up on reload.
    HttpRouter.add(
      "GET",
      "/dashboard.json",
      HttpServerResponse.file(dataPath, {
        headers: { "cache-control": "no-store" },
      }),
    ),
    HttpStaticServer.layer({ root: assetsDir }),
  );
  yield* HttpRouter.serve(routes, {
    disableLogger: true,
    disableListenLog: true,
  }).pipe(
    Layer.provide([
      // Ctrl+C exits at once rather than waiting for responses in flight.
      NodeHttpServer.layerServer(createServer, {
        port,
        disablePreemptiveShutdown: true,
      }),
      NodeHttpPlatform.layer,
    ]),
    Layer.build,
    Effect.catchTag("ServeError", (error) =>
      Effect.fail(new ServerListenError({ port, cause: error.cause })),
    ),
  );

  const url = `http://localhost:${port}`;
  yield* Console.log(
    `Dashboard for ${repoRoot}\nServing on ${url} — press Ctrl+C to stop.`,
  );

  if (open) {
    yield* openInBrowser(url);
  }

  // Keep the process alive until interrupted.
  return yield* Effect.never;
}, Effect.scoped);
