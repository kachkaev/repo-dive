import { createServer } from "node:http";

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
import type { DashboardUi } from "./dashboard-ui-flag.ts";
import { resolveDashboardInputs } from "./resolve-dashboard-inputs.ts";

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
  const { repoRoot, dataPath, assetsDir } = yield* resolveDashboardInputs({
    repoPath,
    ui,
  });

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
