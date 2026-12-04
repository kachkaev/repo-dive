import path from "node:path";
import { DatabaseSync } from "node:sqlite";

import { Console, Effect, FileSystem, Schema } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { causeMessage } from "./cause-message.ts";
import { loadConfig } from "./config.ts";
import { resolveRepoRoot } from "./scan.ts";

/**
 * Failure of a metrics-cube query. It crosses the MCP serialization boundary
 * (see {@link ./mcp.ts}).
 */
export class QueryError extends Schema.TaggedError<QueryError>()("QueryError", {
  reason: Schema.String,
}) {
  override get message(): string {
    return this.reason;
  }
}

export type QueryResult = {
  readonly columns: readonly string[];
  readonly rows: ReadonlyArray<Record<string, unknown>>;
  readonly truncated: boolean;
};

const metricsCubePath = (catalogPath: string): string =>
  path.join(catalogPath, "index", "metrics.sqlite");

/**
 * Runs one read-only SQL statement against the repository's metrics cube.
 * The database is opened read-only, and only SELECT-shaped statements are
 * accepted, so the cube can never be mutated through this path.
 */
const executeQuery = (
  catalogPath: string,
  sql: string,
  maxRows = 1000,
): QueryResult => {
  if (!/^\s*(?:select|with|explain)\b/i.test(sql)) {
    throw new Error(
      "Only read-only queries are supported (SELECT, WITH or EXPLAIN).",
    );
  }

  const db = new DatabaseSync(metricsCubePath(catalogPath), { readOnly: true });
  try {
    const allRows = db.prepare(sql).all();
    const truncated = allRows.length > maxRows;
    const rows = allRows
      .slice(0, maxRows)
      .map((row) => Object.fromEntries(Object.entries(row)));
    const firstRow = rows[0];
    return {
      columns: firstRow ? Object.keys(firstRow) : [],
      rows,
      truncated,
    };
  } finally {
    db.close();
  }
};

const formatCell = (value: unknown): string => {
  if (value === null || value === undefined) {
    return "";
  }
  if (typeof value === "string") {
    return value;
  }
  // SQLite cells are otherwise numbers, bigints or Uint8Array blobs.
  if (
    typeof value === "number" ||
    typeof value === "bigint" ||
    typeof value === "boolean"
  ) {
    return value.toString();
  }
  return JSON.stringify(value);
};

const formatTable = (result: QueryResult): string => {
  if (result.rows.length === 0) {
    return "(no rows)";
  }
  const widths = result.columns.map((column) =>
    Math.max(
      column.length,
      ...result.rows.map((row) => formatCell(row[column]).length),
    ),
  );
  const line = (cells: readonly string[]) =>
    cells.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join("  ");
  return [
    line(result.columns),
    line(widths.map((width) => "-".repeat(width))),
    ...result.rows.map((row) =>
      line(result.columns.map((column) => formatCell(row[column]))),
    ),
    ...(result.truncated ? ["… (truncated)"] : []),
  ].join("\n");
};

/** {@link executeQuery} lifted into Effect with a typed failure. */
export const query = Effect.fnUntraced(function* (
  catalogPath: string,
  sql: string,
  maxRows?: number,
): Effect.fn.Return<QueryResult, QueryError, FileSystem.FileSystem> {
  const fs = yield* FileSystem.FileSystem;
  const dbPath = metricsCubePath(catalogPath);
  if (!(yield* fs.exists(dbPath).pipe(Effect.orElseSucceed(() => false)))) {
    return yield* new QueryError({
      reason: `No metrics cube at ${dbPath} — run \`repo-dive scan\` and \`repo-dive index\` first.`,
    });
  }
  return yield* Effect.try({
    try: () => executeQuery(catalogPath, sql, maxRows),
    catch: (cause) => new QueryError({ reason: causeMessage(cause) }),
  });
});

export const runQuery = Effect.fn("runQuery")(function* ({
  repoPath,
  sql,
  json,
}: {
  readonly repoPath: string;
  readonly sql: string;
  readonly json: boolean;
}): Effect.fn.Return<
  void,
  Error,
  ChildProcessSpawner.ChildProcessSpawner | FileSystem.FileSystem
> {
  const repoRoot = yield* resolveRepoRoot(repoPath);
  const { catalogPath } = yield* loadConfig(repoRoot);
  const result = yield* query(catalogPath, sql);
  yield* Console.log(
    json ? JSON.stringify(result.rows, undefined, 2) : formatTable(result),
  );
});
