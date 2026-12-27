import { Console, Effect, type FileSystem } from "effect";
import type { ChildProcessSpawner } from "effect/process";

import { loadConfig } from "../shared/config.ts";
import { resolveRepoRoot } from "../shared/git.ts";
import { query, type QueryResult } from "../shared/query.ts";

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
