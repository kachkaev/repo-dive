import { Argument, Command, Flag } from "effect/cli";

import { runQuery } from "./query-command/run-query.ts";

export const queryCommand = Command.make("query", {
  repoPath: Flag.String("repo").pipe(
    Flag.withDefault("."),
    Flag.withDescription(
      "Path to the git repository whose metrics cube to query (defaults to the current directory)",
    ),
  ),
  json: Flag.Boolean("json").pipe(
    Flag.withDefault(false),
    Flag.withDescription("Print rows as JSON instead of a table"),
  ),
  sql: Argument.String("sql").pipe(
    Argument.withDescription(
      'A read-only SQL statement, e.g. "SELECT metric, sum(value) FROM facts GROUP BY metric"',
    ),
  ),
}).pipe(
  Command.withDescription(
    "Run a read-only SQL query against the metrics cube (tables: commits, facts)",
  ),
  Command.withHandler((config) =>
    runQuery({
      repoPath: config.repoPath,
      sql: config.sql,
      json: config.json,
    }),
  ),
);
