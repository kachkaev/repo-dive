import { NodeRuntime, NodeServices } from "@effect/platform-node";
import { Cause, Console, Effect, PlatformError, Runtime, Schema } from "effect";
import { CliError, Command, Flag } from "effect/cli";

import packageJson from "../package.json" with { type: "json" };
import { collectorsCommand } from "./cli/collectors-command.ts";
import { dashboardCommand } from "./cli/dashboard-command.ts";
import { gcCommand } from "./cli/gc-command.ts";
import { ignoreCommand } from "./cli/ignore-command.ts";
import { indexCommand } from "./cli/index-command.ts";
import { mcpCommand } from "./cli/mcp-command.ts";
import { queryCommand } from "./cli/query-command.ts";
import { reportCommand } from "./cli/report-command.ts";
import { scanCommand } from "./cli/scan-command.ts";
import { defaultDashboardPort } from "./cli/shared/config.ts";
import { runDashboard } from "./cli/shared/dashboard-server.ts";
import { dashboardUiFlag } from "./cli/shared/dashboard-ui-flag.ts";
import { runIndex } from "./cli/shared/indexing.ts";
import { runScan } from "./cli/shared/scan.ts";
import { statusCommand } from "./cli/status-command.ts";

const cli = Command.make("repo-dive", {
  repoPath: Flag.String("repo").pipe(
    Flag.withDefault("."),
    Flag.withDescription(
      "Path to the git repository to analyze (defaults to the current directory)",
    ),
  ),
  port: Flag.Int("port").pipe(
    Flag.withDefault(defaultDashboardPort),
    Flag.withDescription("Port to serve the dashboard on"),
  ),
  open: Flag.Boolean("open").pipe(
    Flag.withDefault(true),
    Flag.withDescription(
      "Open the dashboard in the default browser (default: --open; pass --no-open to disable)",
    ),
  ),
  ui: dashboardUiFlag,
}).pipe(
  Command.withDescription(
    "Derive insights from a git repository's history. " +
      "Without a subcommand, runs the whole pipeline: scan → index → dashboard.",
  ),
  Command.withHandler(
    Effect.fn("runPipeline")(function* (config) {
      yield* Console.log("Step 1/3 — scan: collecting per-commit snapshots…");
      yield* runScan({ repoPath: config.repoPath });
      yield* Console.log("\nStep 2/3 — index: rolling up the metrics cube…");
      yield* runIndex({ repoPath: config.repoPath });
      yield* Console.log("\nStep 3/3 — dashboard:");
      yield* runDashboard({
        repoPath: config.repoPath,
        port: config.port,
        open: config.open,
        ui: config.ui,
      });
    }),
  ),
  Command.withSubcommands([
    scanCommand,
    indexCommand,
    dashboardCommand,
    reportCommand,
    queryCommand,
    mcpCommand,
    statusCommand,
    collectorsCommand,
    gcCommand,
    ignoreCommand,
  ]),
);

/**
 * Failure that {@link NodeRuntime.runMain} must not log again: the message has
 * already been printed to stderr (see `Runtime.errorReported`). The process
 * still exits non-zero.
 */
class ReportedCliFailure extends Schema.TaggedError<ReportedCliFailure>()(
  "ReportedCliFailure",
  {},
) {
  override readonly [Runtime.errorReported] = false;
}

/**
 * The one line a domain failure prints as. `Effect.try` / `Effect.tryPromise`
 * failures only say "An error occurred in Effect.tryPromise", and a file-system
 * failure with a vague reason only says `Unknown` (a full disk, a name too
 * long) or `BadResource` (a folder where a file was expected, or the reverse), so the error
 * they wrap is what tells the user what went wrong.
 */
const describeFailure = (error: unknown): string => {
  if (!(error instanceof Error)) {
    return String(error);
  }
  const wrapsTheExplanation =
    Cause.isUnknownError(error) ||
    (PlatformError.isPlatformError(error) &&
      (error.reason._tag === "Unknown" || error.reason._tag === "BadResource"));
  return wrapsTheExplanation && error.cause instanceof Error
    ? `${error.message}: ${error.cause.message}`
    : error.message;
};

Command.run(cli, { version: packageJson.version }).pipe(
  // Domain failures print as one friendly line on stderr. CLI-internal errors
  // (--help rendering, Ctrl-C quits) keep the framework's own handling and
  // exit codes.
  Effect.catchIf(
    (error) => !CliError.isCliError(error),
    (error) =>
      Console.error(describeFailure(error)).pipe(
        Effect.andThen(Effect.fail(new ReportedCliFailure())),
      ),
  ),
  Effect.provide(NodeServices.layer),
  NodeRuntime.runMain,
);
