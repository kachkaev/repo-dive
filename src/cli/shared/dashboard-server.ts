import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  Cause,
  Console,
  Effect,
  FiberSet,
  FileSystem,
  Option,
  type PlatformError,
  Schema,
  type Scope,
} from "effect";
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

const mimeTypes: Record<string, string> = {
  ".css": "text/css",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript",
  ".json": "application/json",
  ".map": "application/json",
  ".svg": "image/svg+xml",
};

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
): Effect.fn.Return<
  string | undefined,
  PlatformError.PlatformError,
  FileSystem.FileSystem
> {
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
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem | Scope.Scope
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const config = yield* loadConfig(repoRoot);
  const dataPath = path.join(config.catalogPath, "index", "dashboard.json");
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

  /** What a request gets: its status, its file's type and its contents. */
  const resolveResponse = Effect.fnUntraced(function* (requestUrl: string) {
    const url = URL.parse(requestUrl, "http://localhost");
    if (url === null) {
      return {
        status: 400,
        headers: { "content-type": "text/plain" },
        body: `Bad request URL: ${requestUrl}`,
      };
    }
    if (url.pathname === "/dashboard.json") {
      return {
        status: 200,
        headers: {
          "content-type": "application/json",
          "cache-control": "no-store",
        },
        body: yield* fs.readFile(dataPath),
      };
    }

    const relativePath = url.pathname === "/" ? "index.html" : url.pathname;
    const filePath = path.join(assetsDir, relativePath);
    // Keep requests inside the assets dir and on files; anything else, a
    // folder or a path that runs through a file included, gets the app shell.
    const info = yield* fs.stat(filePath).pipe(Effect.option);
    const safePath =
      filePath.startsWith(assetsDir) &&
      Option.isSome(info) &&
      info.value.type === "File"
        ? filePath
        : path.join(assetsDir, "index.html");
    return {
      status: 200,
      headers: {
        "content-type":
          mimeTypes[path.extname(safePath)] ?? "application/octet-stream",
      },
      body: yield* fs.readFile(safePath),
    };
  });

  // Node calls the request handler outside any fiber, so each request runs
  // as a fiber of its own, interrupted when the server's scope closes.
  const runFork = yield* FiberSet.makeRuntime();
  const server = http.createServer((request, response) => {
    runFork(
      resolveResponse(request.url ?? "/").pipe(
        Effect.matchCause({
          onSuccess: ({ status, headers, body }) => {
            response.writeHead(status, headers);
            response.end(body);
          },
          onFailure: (cause) => {
            response.writeHead(500, { "content-type": "text/plain" });
            response.end(causeMessage(Cause.squash(cause)));
          },
        }),
      ),
    );
  });
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      server.closeAllConnections();
      server.close();
    }),
  );

  // eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- the callback effect genuinely succeeds with no value
  yield* Effect.callback<void, ServerListenError>((resume) => {
    server.on("error", (error) => {
      resume(Effect.fail(new ServerListenError({ port, cause: error })));
    });
    server.listen(port, () => {
      resume(Effect.void);
    });
  });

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
